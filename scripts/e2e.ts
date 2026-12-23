// Drive the end-to-end account tests.
//
//   npm run test:e2e
//
// Builds to its own output directory, serves on its own port against its own
// database, runs the browser suite, and tears it all down. Nothing here
// touches the development server or the real data — an earlier version of
// this project learned that lesson by overwriting a running dev build.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, openSync, readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.E2E_PORT ?? 3210);
const DIST = ".next-e2e";
const dir = mkdtempSync(join(tmpdir(), "jobloop-e2e-"));

// A database of its own, on whatever Postgres DATABASE_URL points at, so the
// suite can create and destroy accounts without touching real data. Dropped
// and recreated each  run, because a test that depends on what a previous run
// left behind is a test that passes for the wrong reason.
const BASE_URL = process.env.DATABASE_URL ?? "";
if (!BASE_URL.startsWith("postgres")) {
  console.error("DATABASE_URL must point at Postgres.");
  process.exit(1);
}
const E2E_DB = "jobloop_e2e";
const swapDatabase = (url: string, name: string) => {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
};
const ADMIN = swapDatabase(BASE_URL, "postgres");
const DB = swapDatabase(BASE_URL, E2E_DB);
// Exercise the invite gate rather than the open-signup path, since the
// deployed configuration is the one worth testing.
const INVITE = "e2e-invite-code";
const env = { ...process.env, DATABASE_URL: DB, DIRECT_URL: DB, NEXT_DIST_DIR: DIST, APP_URL: `http://localhost:${PORT}`, SIGNUP_CODE: INVITE };

function run(cmd: string, args: string[], label: string) {
  const r = spawnSync(cmd, args, { env, stdio: "inherit" });
  if (r.status !== 0) { console.error(`${label} failed`); process.exit(1); }
}

// Refuse to run against a server we did not start. Next renames its process
// to "next-server (v…)", so a stale one survives `pkill -f "next start"` and
// then quietly answers these tests from the wrong database — which looks
// exactly like a broken feature, for as long as it takes to notice.
try {
  await fetch(`http://localhost:${PORT}/login`, { signal: AbortSignal.timeout(1500) });
  console.error(`Something is already listening on :${PORT}. Stop it first, or set E2E_PORT.`);
  console.error(`  ss -ltnp | grep :${PORT}`);
  rmSync(dir, { recursive: true, force: true });
  process.exit(1);
} catch {
  // Nothing there, which is what we want.
}

console.log("· preparing a throwaway database");
{
  const admin = new PrismaClient({ datasources: { db: { url: ADMIN } } });
  // Terminate anything still connected, or DROP blocks.
  await admin.$executeRawUnsafe(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${E2E_DB}' AND pid <> pg_backend_pid()`,
  );
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${E2E_DB}"`);
  await admin.$executeRawUnsafe(`CREATE DATABASE "${E2E_DB}"`);
  await admin.$disconnect();
}
run("npx", ["prisma", "migrate", "deploy"], "migrate");

console.log("· building");
run("npx", ["next", "build"], "build");

console.log(`· serving on :${PORT}`);
// Keep the server's output: when the browser suite fails, the reason is
// usually in here rather than on the page.
const logPath = join(dir, "server.log");
const log = openSync(logPath, "a");

// `detached` puts the server in its own process group. npx spawns next,
// which spawns next-server, so signalling only the pid we hold leaves that
// grandchild holding the port — which is what the guard above kept catching
// on the next run.
const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
  env, stdio: ["ignore", log, log], detached: true,
});

let keepLog = false;
let stopped = false;
const stop = () => {
  if (stopped) return;
  stopped = true;
  // A negative pid signals the whole group, so next-server goes too.
  try { if (server.pid) process.kill(-server.pid, "SIGTERM"); } catch { /* already gone */ }
  if (keepLog) {
    try { console.log(`\nserver log:\n${readFileSync(logPath, "utf8").slice(-3000)}`); } catch { /* nothing written */ }
  }
  rmSync(dir, { recursive: true, force: true });
};
process.on("exit", stop);
process.on("SIGINT", () => { stop(); process.exit(130); });

// Wait for it to answer rather than guessing at a sleep.
let up = false;
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch(`http://localhost:${PORT}/login`);
    if (res.ok) { up = true; break; }
  } catch { /* not listening yet */ }
  await new Promise((r) => setTimeout(r, 500));
}
if (!up) { console.error("the server never came up"); stop(); process.exit(1); }

const test = spawnSync("npx", ["tsx", "tests/e2e/auth.ts"], {
  // The reset link is deliberately never sent to the browser, so the suite
  // reads it where the operator would: the server log.
  env: { ...env, E2E_BASE: `http://localhost:${PORT}`, SIGNUP_CODE: INVITE, E2E_SERVER_LOG: logPath },
  stdio: "inherit",
});
keepLog = test.status !== 0;
stop();
process.exit(test.status ?? 1);

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Test runner.
//
// The suites are plain scripts that print "  PASS …" or "  FAIL …" rather
// than using a framework. That is deliberate: this is a self-hosted app with
// no CI, and a dependency-free runner means anyone who clones it can check
// their copy works with one command and no install step beyond `npm i`.
//
// Some suites need a database (they read real rows and clean up after
// themselves) and some reach the network. Both are skipped with a reason
// rather than failing, so `npm test` is honest on a fresh clone.

// The package is ESM, so __dirname does not exist.
const DIR = dirname(fileURLToPath(import.meta.url));

/** Suites that read or write the local database. */
const NEEDS_DB = new Set([
  "attachment.test.ts",
  "outreach-plan.test.ts",
  "coach-checks.test.ts",
  "scoping.test.ts",
  "queue.test.ts",
]);

/** Suites that make real HTTP calls. `outreach-plan` only does so when an
 *  Apollo key is set, but then it genuinely depends on the network. */
const NEEDS_NET = new Set(["emailfinder.test.ts", "apollo.test.ts", "outreach-plan.test.ts"]);

const only = process.argv[2];
const files = readdirSync(DIR)
  .filter((f) => /\.test\.tsx?$/.test(f))
  .filter((f) => !only || f.includes(only))
  .sort();

const offline = process.env.OFFLINE === "1";
let pass = 0, fail = 0, skipped = 0;
const failed: string[] = [];

for (const file of files) {
  if (offline && NEEDS_NET.has(file)) {
    console.log(`\n── ${file}  (skipped: needs network)`);
    skipped++;
    continue;
  }

  // A .tsx suite needs the automatic JSX runtime, which the app's own
  // tsconfig deliberately leaves to Next.
  const tsconfig = file.endsWith(".tsx") ? "tests/tsconfig.json" : "tsconfig.json";
  const res = spawnSync(
    "npx",
    ["tsx", "--env-file-if-exists=.env", "--tsconfig", tsconfig, join(DIR, file)],
    { encoding: "utf8", cwd: join(DIR, "..") },
  );
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;

  const p = (out.match(/^ *PASS /gm) ?? []).length;
  const f = (out.match(/^ *FAIL /gm) ?? []).length;
  // Two suites print one summary line instead of per-case lines.
  const summary = /all \d+ .* pass/.test(out);

  pass += p;
  fail += f;

  // A suite that exits non-zero has failed, even if some assertions printed
  // PASS before it died. The earlier rule — only count a crash when nothing
  // passed — reported a suite that threw halfway as "ok", and hid a real
  // break for exactly as long as nobody read the output.
  const broke = res.status !== 0;
  const mark = f > 0 || broke ? "FAIL" : "ok";
  console.log(`\n── ${file}  [${mark}]  ${p || (summary ? "(summary)" : 0)} pass, ${f} fail`);

  if (f > 0 || broke) {
    failed.push(file);
    // Only the failing lines, plus the error when it did not run at all.
    // Truncate: a bundled dependency's stack trace can be one line tens of
    // thousands of characters long, and printing it buries the actual fault.
    const lines = out.split("\n").filter((l) => /FAIL|Error|error TS|Cannot find/.test(l));
    for (const l of lines.slice(0, 8)) console.log(`   ${l.trim().slice(0, 300)}`);
    if (NEEDS_DB.has(file)) console.log("   (this suite needs the database — run `npm run db:push` first)");
  }
}

console.log(`\n${"=".repeat(52)}`);
console.log(`${pass} assertions passed, ${fail} failed${skipped ? `, ${skipped} suite(s) skipped` : ""}`);
if (failed.length) {
  console.log(`failing suites: ${failed.join(", ")}`);
  process.exit(1);
}

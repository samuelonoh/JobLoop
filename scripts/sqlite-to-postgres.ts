// Move an existing SQLite database into Postgres.
//
//   SQLITE_PATH=prisma/dev.db DATABASE_URL=postgres://… npm run db:import
//
// One-time, for an install that predates the move. It reads the old file
// directly — the Prisma client is generated for Postgres now and cannot open
// SQLite — and writes through Prisma so every value is checked against the
// schema on the way in.
//
// Three conversions matter, because SQLite has no real types for any of them:
//
//   dates    stored as integer milliseconds, or as text on rows written by
//            raw SQL. Both become Date.
//   booleans stored as 0 and 1.
//   bytes    stored as BLOB, and arrive as Uint8Array.
//
// Which columns are which is read from the old file's own schema rather than
// listed here, so a column added later cannot be silently dropped.
//
// Tables are written parents first, and ids are preserved, so every relation
// still points where it did. Re-running is safe: rows that already exist are
// skipped rather than duplicated.

import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";

const SQLITE = process.env.SQLITE_PATH ?? "prisma/dev.db";

/** Parents before children, so a foreign key never points at a row that is
 *  not there yet. */
const ORDER = [
  "User",
  "Session", "PasswordReset", "Profile",
  "Loop", "Cv", "Company", "CoachMessage", "Interview", "Tailoring", "Outreach",
  "Match",              // needs Loop
  "Application",        // needs Match and Cv
  "ApplicationEvent",   // needs Application
] as const;

/** The Prisma delegate name for a table. */
const delegateOf = (table: string) => table.charAt(0).toLowerCase() + table.slice(1);

type Row = Record<string, unknown>;

function toDate(v: unknown): Date | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return new Date(v);
  if (typeof v === "bigint") return new Date(Number(v));
  // Text form, written by the accounts migration's CURRENT_TIMESTAMP. SQLite
  // writes UTC without a zone, which Date would otherwise read as local time.
  const s = String(v).trim();
  const utc = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) ? `${s.replace(" ", "T")}Z` : s;
  const d = new Date(utc);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function main() {
  const target = process.env.DATABASE_URL ?? "";
  if (!target.startsWith("postgres")) {
    console.error(`DATABASE_URL must point at Postgres; got "${target.slice(0, 24)}…"`);
    process.exit(1);
  }

  const sqlite = new DatabaseSync(SQLITE);
  const pg = new PrismaClient();

  let moved = 0;
  let skipped = 0;

  for (const table of ORDER) {
    const info = sqlite.prepare(`PRAGMA table_info("${table}")`).all() as Row[];
    if (info.length === 0) {
      console.log(`${table.padEnd(18)} not in the old database — skipped`);
      continue;
    }

    const dates = new Set(info.filter((c) => String(c.type).toUpperCase() === "DATETIME").map((c) => String(c.name)));
    const bools = new Set(info.filter((c) => String(c.type).toUpperCase() === "BOOLEAN").map((c) => String(c.name)));
    const blobs = new Set(info.filter((c) => String(c.type).toUpperCase() === "BLOB").map((c) => String(c.name)));

    const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all() as Row[];
    const delegate = (pg as unknown as Record<string, {
      create: (a: { data: Row }) => Promise<unknown>;
      count: (a?: unknown) => Promise<number>;
    }>)[delegateOf(table)];

    let wrote = 0;
    let had = 0;

    for (const row of rows) {
      const data: Row = {};
      for (const [k, v] of Object.entries(row)) {
        if (v === null) { data[k] = null; continue; }
        if (dates.has(k)) data[k] = toDate(v);
        else if (bools.has(k)) data[k] = Boolean(v);
        else if (blobs.has(k)) data[k] = Buffer.from(v as Uint8Array);
        else data[k] = v;
      }

      try {
        await delegate.create({ data });
        wrote++;
      } catch (e) {
        // A row that is already there is not a failure — this script is meant
        // to be safe to run twice. Anything else is.
        if (String(e).includes("Unique constraint")) { had++; continue; }
        console.error(`\n${table}: could not write row ${JSON.stringify(row.id ?? row.userId ?? "?")}`);
        throw e;
      }
    }

    moved += wrote;
    skipped += had;
    console.log(`${table.padEnd(18)} ${String(wrote).padStart(4)} written${had ? `, ${had} already there` : ""}`);
  }

  console.log(`\n${moved} rows moved${skipped ? `, ${skipped} already present` : ""}`);

  // Prove it rather than assume it: every table must match row for row.
  console.log("\nchecking counts match");
  let mismatch = 0;
  for (const table of ORDER) {
    const info = sqlite.prepare(`PRAGMA table_info("${table}")`).all() as Row[];
    if (info.length === 0) continue;
    const before = (sqlite.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).all() as { n: number }[])[0].n;
    const delegate = (pg as unknown as Record<string, { count: () => Promise<number> }>)[delegateOf(table)];
    const after = await delegate.count();
    const same = before === after;
    if (!same) mismatch++;
    console.log(`  ${same ? "ok  " : "FAIL"} ${table.padEnd(18)} ${before} -> ${after}`);
  }

  sqlite.close();
  await pg.$disconnect();

  if (mismatch) {
    console.error(`\n${mismatch} table(s) did not match. The Postgres database is NOT a faithful copy.`);
    process.exit(1);
  }
  console.log("\nevery table matches");
}

main();

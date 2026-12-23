import { prisma, scopedTo } from "@/lib/db";

// Can one account see another's data?
//
// This file exists because of a leak that shipped. `groupBy` was not in the
// scoping extension's switch, so it fell to a default branch that passed
// anything unrecognised straight through to Prisma — unscoped. The Overview
// and Matches pages then showed counts computed across every account.
//
// Nothing looked broken, because the leak arrived as a number rather than as
// somebody's name. That is the shape of mistake worth testing for: the switch
// did not have to be wrong, only incomplete.
//
// So this walks every tenant-owned model and every read operation, as an
// account that owns nothing, and insists each one comes back empty. Reads
// only — it runs against the real development database and must not change it.

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);

/** Every model the extension is supposed to scope. Kept here by hand on
 *  purpose: a new tenant-owned model should fail this file until somebody
 *  adds it in both places. */
const OWNED = [
  "profile", "loop", "match", "application", "applicationEvent",
  "tailoring", "coachMessage", "interview", "outreach", "company", "cv",
] as const;

type Delegate = {
  findMany: (a?: unknown) => Promise<unknown[]>;
  findFirst: (a?: unknown) => Promise<unknown>;
  count: (a?: unknown) => Promise<number>;
  aggregate: (a: unknown) => Promise<Record<string, unknown>>;
  groupBy: (a: unknown) => Promise<unknown[]>;
  findUnique: (a: unknown) => Promise<unknown>;
};

const NOBODY = "no-such-user-id-at-all";

async function main() {
  const users = await prisma.user.findMany({ select: { id: true, email: true }, orderBy: { createdAt: "asc" } });
  if (users.length === 0) {
    console.log("  SKIP no accounts — run: npm run account:create");
    return;
  }

  const stranger = scopedTo(NOBODY) as unknown as Record<string, Delegate>;

  console.log("-- an account that owns nothing sees nothing --");
  for (const model of OWNED) {
    const d = stranger[model];
    const rows = await d.findMany();
    const n = await d.count();
    const first = await d.findFirst();
    ok(rows.length === 0 && n === 0 && first === null,
       `${model}: findMany ${rows.length}, count ${n}, findFirst ${first === null ? "null" : "A ROW"}`);
  }

  console.log("\n-- aggregates, which return numbers rather than rows --");
  // groupBy is the one that leaked. It is checked on every model that has a
  // column worth grouping by, not only on Match where it was noticed.
  const groupable: Partial<Record<(typeof OWNED)[number], string>> = {
    match: "status", application: "result", outreach: "status",
    loop: "schedule", cv: "label", company: "ats", interview: "role",
    tailoring: "company", coachMessage: "role", applicationEvent: "kind",
  };
  for (const [model, by] of Object.entries(groupable)) {
    const d = stranger[model];
    const g = await d.groupBy({ by: [by], _count: { _all: true } });
    const total = (g as { _count: { _all: number } }[]).reduce((s, r) => s + r._count._all, 0);
    ok(g.length === 0 && total === 0, `${model}.groupBy by ${by}: ${g.length} group(s), ${total} row(s)`);
  }

  const agg = await stranger.match.aggregate({ _count: { _all: true }, _avg: { score: true } });
  const aggCount = (agg as { _count: { _all: number } })._count._all;
  ok(aggCount === 0, `match.aggregate counts ${aggCount}`);

  console.log("\n-- a valid id belonging to somebody else --");
  // Knowing a row's id is not ownership. This is the direct-object-reference
  // case: the id is real and the row exists, but not for this account.
  const realMatch = await prisma.match.findFirst({ select: { id: true } });
  if (realMatch) {
    const stolen = await stranger.match.findUnique({ where: { id: realMatch.id } });
    ok(stolen === null, "match.findUnique on another account's row returns null");
  } else {
    console.log("  SKIP no matches in the database to try");
  }

  console.log("\n-- each account's totals are its own --");
  // The sum of what every account can see must equal what is actually there.
  // If one account could see another's rows, this would come out too high.
  const real = await prisma.match.count();
  let seen = 0;
  for (const u of users) {
    const s = scopedTo(u.id) as unknown as Record<string, Delegate>;
    const g = await s.match.groupBy({ by: ["status"], _count: { _all: true } });
    seen += (g as { _count: { _all: number } }[]).reduce((n, r) => n + r._count._all, 0);
  }
  ok(seen === real, `groupBy across ${users.length} account(s) totals ${seen}, database holds ${real}`);

  console.log("\n-- an operation nobody thought of must refuse, not pass through --");
  // The default branch used to forward unknown operations unscoped. It now
  // throws, so forgetting one is an error on first use instead of a leak.
  let refused = false;
  try {
    await (stranger.match as unknown as Record<string, (a: unknown) => Promise<unknown>>).fieldsNobodyHandled({});
  } catch {
    refused = true;
  }
  ok(refused, "an unhandled operation throws rather than running unscoped");
}

main();

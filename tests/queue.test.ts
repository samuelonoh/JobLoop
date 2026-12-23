import { prisma, runAs, SELF } from "@/lib/db";
import { queueLoop, queueDueLoops, isDue, nextRunAt } from "@/lib/runner";

// Queuing a loop, which is what pressing Run does now.
//
// Scoring a loop is one AI call per job found, in sequence. On a host that
// caps a request at sixty seconds that cannot happen inside the request, so
// the button writes a row and a worker picks it up.
//
// None of this spends anything: the queue is a column, and these tests stop
// at the point the worker would start scoring.

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);

async function main() {
  const owner = await prisma.user.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!owner) { console.log("  SKIP no accounts — run: npm run account:create"); return; }

  await runAs(owner.id, async () => {
    const { db } = await import("@/lib/db");

    // A loop of its own, removed at the end, so a developer's real loops are
    // neither read nor disturbed.
    const loop = await db.loop.create({
      data: {
        userId: SELF,
        title: "queue test — delete me",
        keywords: "nothing-should-match-this-xyzzy",
        schedule: "manual",
        active: false,
      },
    });

    // queueDueLoops touches every loop this account has, not only the one
    // made here, so remember what it found and put it back afterwards. A test
    // that leaves somebody's real loops queued has spent their money.
    const before = await db.loop.findMany({ select: { id: true, queuedAt: true, queuedPaid: true } });

    try {
      console.log("-- pressing Run --");
      ok(loop.queuedAt === null, "a new loop is not queued");

      await queueLoop(loop.id);
      const queued = await db.loop.findUnique({ where: { id: loop.id } });
      ok(queued?.queuedAt !== null, "queueLoop marks it");
      ok(queued?.queuedPaid === false, "and does not opt into paid sources by default");

      await queueLoop(loop.id, true);
      const paid = await db.loop.findUnique({ where: { id: loop.id } });
      ok(paid?.queuedPaid === true, "asking for paid sources is recorded");

      // The point of the whole change: the press returns at once.
      const started = Date.now();
      await queueLoop(loop.id);
      ok(Date.now() - started < 1000, `queuing returns immediately (${Date.now() - started}ms)`);

      console.log("\n-- a queued run clears the error from the last one --");
      await db.loop.update({ where: { id: loop.id }, data: { lastError: "something broke" } });
      await queueLoop(loop.id);
      const cleared = await db.loop.findUnique({ where: { id: loop.id } });
      ok(cleared?.lastError === "", "the old failure is cleared when it is asked to run again");

      console.log("\n-- what the worker picks up --");
      // Paused and manual, but asked for: the button is the instruction.
      ok(cleared?.active === false && cleared?.schedule === "manual",
         "this loop is paused and on no schedule");
      ok(isDue({ active: false, schedule: "daily", lastRunAt: null }) === false,
         "a paused loop is never due on its own");
      ok(nextRunAt({ schedule: "manual", lastRunAt: null }) === null,
         "and a manual loop has no next run");
      // runDueLoops selects on `active OR queuedAt not null`, so a paused,
      // manual, queued loop is still collected. Checked by query rather than
      // by running it, because running it would score jobs and cost money.
      const collected = await db.loop.findMany({
        where: { OR: [{ active: true }, { queuedAt: { not: null } }] },
        select: { id: true },
      });
      ok(collected.some((l) => l.id === loop.id),
         "but the worker still collects it, because it was asked for");

      console.log("\n-- queueing everything due --");
      await db.loop.update({ where: { id: loop.id }, data: { queuedAt: null, active: true, schedule: "6h", lastRunAt: new Date(Date.now() - 7 * 3600_000) } });
      const n = await queueDueLoops();
      ok(n >= 1, `queueDueLoops queued ${n} loop(s)`);
      const after = await db.loop.findUnique({ where: { id: loop.id } });
      ok(after?.queuedAt !== null, "including the one whose schedule had come round");

      // One that is not due must be left alone.
      await db.loop.update({ where: { id: loop.id }, data: { queuedAt: null, lastRunAt: new Date() } });
      await queueDueLoops();
      const fresh = await db.loop.findUnique({ where: { id: loop.id } });
      ok(fresh?.queuedAt === null, "a loop that just ran is not queued again");
    } finally {
      await db.loop.delete({ where: { id: loop.id } });
      for (const l of before) {
        if (l.id === loop.id) continue;
        await db.loop.update({ where: { id: l.id }, data: { queuedAt: l.queuedAt, queuedPaid: l.queuedPaid } });
      }
    }
  });
}

main();

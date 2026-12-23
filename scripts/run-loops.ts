// Worker entry: run loops that are due per their schedule, then exit.
// Schedule the worker often; each loop fires on its own cadence (6h/12h/daily).
//   */30 * * * *  cd ~/jobloop && npm run run:loops
// Force every active loop regardless of schedule:  RUN_ALL=1 npm run run:loops
//
// There is no request here and therefore no session, so each account is run
// explicitly inside `runAs`. Without that the scoped `db` has nobody to be
// and refuses — which is the behaviour we want, since a job runner quietly
// querying across every account is exactly the bug worth preventing.
import { allUsers, runAs } from "../src/lib/db";
import { runDueLoops, runAllLoops, refreshCompanyBoards } from "../src/lib/runner";

const accounts = await allUsers();
if (accounts.length === 0) {
  console.log("no accounts yet — nothing to run");
  process.exit(0);
}

let ran = 0;
for (const account of accounts) {
  await runAs(account.id, async () => {
    // Keep saved career-page tokens honest before pulling from them.
    const boards = await refreshCompanyBoards();
    if (boards.checked) {
      console.log(`${account.email} boards: re-checked ${boards.checked}${boards.broken.length ? `, ${boards.broken.length} now empty/unreachable: ${boards.broken.join(", ")}` : ", all healthy"}`);
    }

    const results = process.env.RUN_ALL ? await runAllLoops() : await runDueLoops();
    for (const r of results) {
      const dropped = r.droppedKeyword + r.droppedLocation + r.droppedRemote;
      console.log(
        `${account.email} loop ${r.loopId}: fetched=${r.fetched} filtered-out=${dropped}` +
        ` (keyword ${r.droppedKeyword}, location ${r.droppedLocation}, remote ${r.droppedRemote})` +
        ` excluded=${r.excluded} scored=${r.newMatches} kept=${r.kept}`,
      );
    }
    ran += results.length;
  });
}

if (ran === 0) console.log("no loops due");
process.exit(0);

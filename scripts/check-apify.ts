// Are the Apify-backed sources working? Each one that runs costs one actor run.
import { sources } from "../src/lib/sources";
import { apifyConfigured } from "../src/lib/sources/apify";

if (!apifyConfigured()) {
  console.log("No APIFY_TOKEN set, so every Apify source is skipped.\n");
  console.log("  1. https://console.apify.com -> Settings -> API & Integrations");
  console.log("  2. Put the token in .env:  APIFY_TOKEN=apify_api_xxxx");
  console.log("  3. Run this again, then restart the dev server.");
  process.exit(0);
}

const paid = sources.filter((s) => s.paid);
console.log(`checking ${paid.length} Apify source(s). Each costs one run.\n`);

for (const src of paid) {
  const t = Date.now();
  process.stdout.write(`  ${(src.label ?? src.name).padEnd(10)} `);
  try {
    const jobs = await src.search({ keywords: "frontend developer", location: "", remoteOnly: true });
    const withDesc = jobs.filter((j) => j.description.length > 100).length;
    const withUrl = jobs.filter((j) => /^https?:\/\//.test(j.jobUrl)).length;
    console.log(`${String(jobs.length).padStart(3)} jobs in ${((Date.now() - t) / 1000).toFixed(0)}s   ${withDesc} with descriptions, ${withUrl} with links`);
    for (const j of jobs.slice(0, 2)) {
      console.log(`      ${j.title.slice(0, 42).padEnd(44)} ${j.company.slice(0, 20).padEnd(22)} ${j.location.slice(0, 24)}`);
    }
    if (!jobs.length) console.log("      nothing came back — check the actor name and the country setting");
  } catch (e) {
    console.log(`failed: ${(e as Error).message.slice(0, 90)}`);
  }
}
process.exit(0);

// Does the Adzuna setup actually work? Reports per configured country.
import { adzunaCheck, adzunaConfigured, adzunaCountries } from "../src/lib/sources/adzuna";

if (!adzunaConfigured()) {
  console.log("Adzuna is not configured.\n");
  console.log("  1. Sign up (free): https://developer.adzuna.com");
  console.log("  2. Put the two values in .env:\n");
  console.log("       ADZUNA_APP_ID=your-id");
  console.log("       ADZUNA_APP_KEY=your-key");
  console.log("       ADZUNA_COUNTRY=gb        # or several: gb,za,us\n");
  console.log("  3. Run this again, then restart the dev server.");
  process.exit(0);
}

console.log(`countries configured: ${adzunaCountries().join(", ") || "(none valid)"}\n`);
let bad = 0;
for (const r of await adzunaCheck()) {
  if (!r.ok) bad++;
  console.log(`  ${r.ok ? "OK  " : "FAIL"} ${r.country.padEnd(4)} ${r.detail}`);
}
console.log(bad ? `\n${bad} problem(s) above. A country Adzuna does not serve will never return jobs.` : "\nAll good — Adzuna will be included in every loop run.");
process.exit(0);

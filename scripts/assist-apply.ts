// Assisted apply for one match. Opens a real browser, prefills, waits for you.
// Usage: npm run apply -- <matchId> [cvIdOrLabel]
//   cvIdOrLabel selects a CV variant for A/B tracking (default: Primary).
import { assistApply } from "../src/lib/apply";

const matchId = process.argv[2];
const cvRef = process.argv[3];
if (!matchId) {
  console.error("usage: npm run apply -- <matchId> [cvIdOrLabel]");
  process.exit(1);
}

await assistApply(matchId, cvRef);
process.exit(0);

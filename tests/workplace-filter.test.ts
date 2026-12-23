import { matchesWorkplace } from "@/lib/filter";
const j = (location: string, title = "Engineer") => ({ jobUrl: "u", title, company: "c", location, description: "", source: "x" });
const cases: [string, string, boolean][] = [
  ["Remote — New York, NY", "remote", true],
  ["Hybrid — Lagos", "remote", true],
  ["Hybrid — Lagos", "hybrid", true],
  ["Remote", "hybrid", false],
  ["New York, NY", "remote", false],
  ["New York, NY", "onsite", true],
  ["Remote", "onsite", false],
  ["Hybrid — Lagos", "onsite", true],
  ["anywhere", "", true],
];
let bad = 0;
for (const [loc, want, exp] of cases) {
  const got = matchesWorkplace(j(loc) as never, want);
  if (got !== exp) { bad++; console.log("FAIL", loc, want, "got", got, "want", exp); }
}
console.log(bad ? `${bad} failed` : `all ${cases.length} workplace cases pass`);

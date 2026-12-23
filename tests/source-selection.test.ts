import { selectSources } from "@/lib/runner";
const names = (a: { name: string }[]) => a.map((s) => s.name);
const paidIn = (a: { name: string }[]) => names(a).filter((n) => n === "linkedin" || n === "indeed");

const cases: [string, string[], string[]][] = [
  ["schedule (free only)", paidIn(selectSources(false)), []],
  ["linkedin button", paidIn(selectSources(true, ["linkedin"])), ["linkedin"]],
  ["indeed button", paidIn(selectSources(true, ["indeed"])), ["indeed"]],
  ["unknown name", paidIn(selectSources(true, ["bogus"])), []],
  ["no name = all paid", paidIn(selectSources(true)), ["linkedin", "indeed"]],
  ["blank name = all paid", paidIn(selectSources(true, [" "])), ["linkedin", "indeed"]],
];
let bad = 0;
for (const [label, got, want] of cases) {
  const ok = JSON.stringify(got.sort()) === JSON.stringify(want.sort());
  if (!ok) { bad++; console.log("FAIL", label, "got", got, "want", want); }
}
// Free boards must survive every variant.
if (!names(selectSources(true, ["linkedin"])).includes("remotive")) { bad++; console.log("FAIL free boards dropped"); }
console.log(bad ? `${bad} failed` : `all ${cases.length + 1} source-selection cases pass`);

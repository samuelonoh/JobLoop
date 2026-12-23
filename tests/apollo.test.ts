import { sameCompany, enrichCompany, confirmDomain, apolloConfigured, apolloOutOfCredits } from "@/lib/apollo";

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);

async function main() {
  console.log("-- company name matching --");
  const same: [string, string][] = [
    ["Lemon.io", "Lemon.io"],
    ["Lemon.io", "lemon io"],
    ["Acme, Inc.", "Acme"],
    ["Stripe", "Stripe Inc"],
    ["Modern Family Law", "Modern Family Law PC"],
    ["Vercel", "Vercel Inc."],
    ["37signals", "37 Signals"],
  ];
  for (const [a, b] of same) ok(sameCompany(a, b), `"${a}" matches "${b}"`);

  const different: [string, string][] = [
    ["Lemon.io", "Lemonio Media"],
    ["Stripe", "Striped Goods"],
    ["Acme", "Globex"],
    ["", "Acme"],
    ["Acme", ""],
  ];
  for (const [a, b] of different) ok(!sameCompany(a, b), `"${a}" does not match "${b}"`);

  console.log("\n-- without a key, nothing happens --");
  const key = process.env.APOLLO_API_KEY;
  delete process.env.APOLLO_API_KEY;
  ok(apolloConfigured() === false, "apolloConfigured() is false with no key");
  ok((await enrichCompany("stripe.com")) === null, "enrichCompany returns null with no key");
  const noKey = await confirmDomain("Stripe", "stripe.com");
  ok(noKey.certain === false && noKey.domain === "stripe.com" && noKey.org === null,
     "confirmDomain leaves the guess untouched and uncertain with no key");
  if (key) process.env.APOLLO_API_KEY = key;

  if (!key) {
    console.log("\n-- live checks skipped: APOLLO_API_KEY not set --");
    return;
  }

  // organizations/enrich is the one endpoint a free plan may call, but it
  // still spends the monthly credit allowance. Once that runs out everything
  // returns 422 and there is nothing to assert about — the feature degrades
  // to "domain not confirmed", which is what it did before Apollo existed.
  console.log("\n-- live enrichment --");
  const lemon = await enrichCompany("lemon.io");
  if (apolloOutOfCredits()) {
    console.log("  SKIP Apollo is out of credits this month — live checks cannot run");
    return;
  }
  ok(lemon !== null && sameCompany(lemon.name, "Lemon.io"), `lemon.io -> ${lemon?.name ?? "(nothing)"}`);
  ok((lemon?.staff ?? 0) > 0, `headcount came back (${lemon?.staff ?? 0})`);

  // The bug this whole check exists to catch: a slug that reads like a domain.
  const wrong = await enrichCompany("lemonio.com");
  ok(wrong === null, "lemonio.com is not a company Apollo knows");

  console.log("\n-- domain confirmation --");
  const good = await confirmDomain("Lemon.io", "lemon.io");
  ok(good.certain && good.wrongCompany === null, "a correct guess is promoted to certain");

  const bad = await confirmDomain("Lemon.io", "lemonio.com");
  ok(!bad.certain && bad.wrongCompany === null, "an unknown domain stays uncertain and blames nobody");

  // A real domain belonging to somebody else entirely.
  const mismatch = await confirmDomain("Lemon.io", "stripe.com");
  ok(!mismatch.certain && mismatch.wrongCompany !== null,
     `a domain owned by another company is named: ${mismatch.wrongCompany ?? "(not caught)"}`);

  console.log("\n-- the cache spares the rate limit --");
  const t0 = Date.now();
  await enrichCompany("lemon.io");
  ok(Date.now() - t0 < 50, "a repeat lookup is served from cache");
}

main();

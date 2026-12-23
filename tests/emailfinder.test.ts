import { deriveDomain, findCandidates, candidateNote, rank, hunterConfigured, chooseRecipient } from "@/lib/emailfinder";

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);

async function main() {
  console.log("-- domain derivation --");
  const cases: [string, string, string, boolean][] = [
    // company, jobUrl, expected domain, expected certainty
    ["Stripe", "https://stripe.com/jobs/listing/123", "stripe.com", true],
    ["Interdependence", "https://job-boards.greenhouse.io/interdependence/jobs/544", "interdependence.com", false],
    ["Tata Consultancy Services", "https://www.linkedin.com/jobs/view/123", "tataconsultancyservices.com", false],
    ["Modern Family Law", "", "modernfamilylaw.com", false],
    ["Askable", "https://careers.askable.com/roles/9", "askable.com", true],
    ["Acme", "https://jobs.acme.co.uk/9", "acme.co.uk", true],
    ["Careers", "https://careers.io/9", "careers.io", true],
    // A company name that already is a domain must survive intact.
    ["Lemon.io", "", "lemon.io", true],
    ["Lemon.io", "https://www.linkedin.com/jobs/view/9", "lemon.io", true],
    ["Monzo.com", "", "monzo.com", true],
    ["37signals", "", "signals.com", false],
    ["", "", "", false],
  ];
  for (const [co, url, want, certain] of cases) {
    const got = deriveDomain(co, url);
    ok(got.domain === want && got.certain === certain,
       `${co || "(none)"} + ${url ? new URL(url).hostname : "(no url)"} -> ${got.domain} (certain=${got.certain})`);
  }

  console.log("\n-- a board URL must never become the domain --");
  for (const host of ["linkedin.com", "indeed.com", "greenhouse.io", "job-boards.greenhouse.io", "lever.co", "remoteok.com"]) {
    const got = deriveDomain("Acme", `https://${host}/jobs/1`);
    ok(got.domain !== host && got.certain === false, `${host} rejected (got ${got.domain})`);
  }

  console.log("\n-- ranking --");
  ok(rank({ email: "a@b.com", source: "hunter", score: 95 }) > rank({ email: "j.doe@b.com", source: "hunter-pattern", score: 95 }),
     "a person Hunter published outranks an address Hunter worked out");
  ok(rank({ email: "a@b.com", source: "hunter", score: 95 }) > rank({ email: "b@b.com", source: "hunter", score: 40 }),
     "and higher confidence outranks lower");
  ok(rank({ email: "a@b.com", source: "hunter", score: 95, mx: false }) < rank({ email: "x@b.com", source: "hunter-pattern" }),
     "a dead domain sinks below everything");
  ok(rank({ email: "x@b.com", source: "hunter", disposable: true }) < 0, "disposable addresses score negative");

  console.log("\n-- live lookup (one real company) --");
  const found = await findCandidates("stripe.com");
  if (hunterConfigured()) {
    ok(found.length > 0, `${found.length} candidates for stripe.com`);
    ok(found.every((c) => c.mx !== undefined), "every candidate was screened");
    ok(found.every((c) => c.source === "hunter" || c.source === "hunter-pattern"),
       "every candidate came from Hunter — none were built here");
    ok(found[0].source === "hunter", `best is a published person (${found[0]?.email})`);
    for (const c of found.slice(0, 4)) console.log(`     ${c.email.padEnd(28)} ${candidateNote(c)}`);
  } else {
    // Nothing is invented to fill the gap. An empty list is the honest answer.
    ok(found.length === 0, "without a Hunter key there are no candidates at all");
  }

  console.log("\n-- a domain that cannot receive mail --");
  const dead = await findCandidates("this-domain-does-not-exist-9z8y7x.com");
  // There is nothing to return: Hunter has no one there, and JobLoop no
  // longer manufactures addresses to pad the list out.
  ok(dead.length === 0, "returns nothing rather than inventing something");

  // The note still has to be right for a candidate whose domain went dead
  // between being found and being looked at.
  ok(candidateNote({ email: "a@b.com", source: "hunter", mx: false }) === "This domain cannot receive email",
     "a dead domain is still called out on a candidate that has one");
}
main();

// --- recipient choice -------------------------------------------------------
// Appended as its own entry point: these cases never touch the network, so
// they run whether or not a Hunter key is set.

async function recipientCases() {
  const ok2 = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);
  console.log("\n-- choosing who the draft is addressed to --");

  const none = await chooseRecipient([]);
  ok2(none.email === "" && none.candidate === null && none.spent === 0,
      "no candidates spends nothing and addresses nobody");

  // Hunter observed this person. Paying to re-confirm buys nothing.
  const person = { email: "ada@acme.com", source: "hunter" as const, name: "Ada Lovelace", position: "Head of Talent", score: 95 };
  const inferred = { email: "a.lovelace@acme.com", source: "hunter-pattern" as const, score: 70 };
  const found = await chooseRecipient([person, inferred]);
  ok2(found.email === "ada@acme.com", "a published person is chosen over an inferred address");
  ok2(found.spent === 0, "and costs no verification");
  ok2(found.candidate?.name === "Ada Lovelace", "their name comes back for the salutation");
  ok2(found.verdict === null && found.allBad === false, "with no verdict and no alarm");

  // An inferred address on a domain already known not to accept mail: free to
  // rule out, so no verification is bought for it either.
  const dead = await chooseRecipient([{ email: "a.b@nowhere.test", source: "hunter-pattern" as const, mx: false }]);
  ok2(dead.spent === 0, "a domain with no MX is skipped without paying");

  if (!hunterConfigured()) {
    const noKey = await chooseRecipient([inferred]);
    ok2(noKey.email === inferred.email, "without a key the best-ranked candidate is still used");
    ok2(noKey.spent === 0 && noKey.verdict === null, "and nothing is spent or claimed");
  }
}

recipientCases();

async function legacyCases() {
  const ok3 = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);
  console.log("\n-- addresses saved before the Hunter-only rule --");

  const old = { email: "careers@acme.com", source: "legacy" as const };
  ok3(rank(old) < rank({ email: "x@acme.com", source: "hunter-pattern" }),
      "a legacy address ranks below anything Hunter supplied");
  ok3(candidateNote(old).includes("verify"), `note tells you to check it: "${candidateNote(old)}"`);

  // It must never be taken on trust the way a published person is.
  const picked = await chooseRecipient([{ ...old, mx: false }]);
  ok3(picked.spent === 0, "a dead domain still costs nothing to rule out");
}

legacyCases();

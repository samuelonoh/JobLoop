import { db, prisma, runAs } from "@/lib/db";
import { planOutreach } from "@/lib/outreach-plan";
import { mailFault } from "@/lib/coldmail";
import { apolloConfigured, apolloOutOfCredits } from "@/lib/apollo";

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);

async function main() {
  const match = await db.match.findFirst({ select: { id: true, title: true, company: true, description: true } });

  console.log("-- the empty form, which used to sail through --");
  const empty = await planOutreach({});
  ok(Boolean(empty.fault), `refused: "${empty.fault}"`);
  ok(empty.domain === "", "no domain invented");

  const blankish = await planOutreach({ matchId: "", company: "   ", domain: "" });
  ok(Boolean(blankish.fault), "whitespace-only company is still empty");

  console.log("\n-- company only, no job (the reported bug) --");
  const spec = await planOutreach({ company: "Stripe" });
  ok(spec.fault === null, "accepted");
  ok(spec.domain === "stripe.com", `domain derived from the name (${spec.domain})`);
  // A name-derived domain starts as a guess. With an Apollo key the guess is
  // checked against the real company behind it, and a correct one is promoted
  // — which is the whole point of that check.
  if (apolloConfigured() && !apolloOutOfCredits()) {
    ok(spec.domainCertain === true, "guess confirmed against Apollo and promoted to a fact");
    ok(spec.domainBelongsTo === null, "and nobody else is blamed for it");
  } else {
    ok(spec.domainCertain === false,
       apolloConfigured()
         ? "flagged as a guess — Apollo is out of credits, so nothing confirmed it"
         : "flagged as a guess, not a fact, with no Apollo key");
  }

  // The failure the check exists for: a plausible string nobody owns.
  const wrong = await planOutreach({ company: "Lemonio Media" });
  ok(wrong.fault === null, "a company whose domain cannot be confirmed still plans");
  ok(wrong.domainCertain === false, "but is never promoted to certain");
  ok(spec.speculative === true, "marked speculative — there is no role to name");
  ok(spec.jobTitle === "" && spec.jobDescription === "", "no job title or ad invented");
  ok(spec.matchId === null, "not attached to a job");

  console.log("\n-- company that is already a domain --");
  const lemon = await planOutreach({ company: "Lemon.io" });
  ok(lemon.domain === "lemon.io", `Lemon.io -> ${lemon.domain}`);
  ok(lemon.domainCertain === true, "treated as certain, because it is one");

  console.log("\n-- a domain typed by hand wins --");
  const typed = await planOutreach({ company: "Stripe", domain: "https://www.stripe.co.uk/careers" });
  ok(typed.domain === "stripe.co.uk", `cleaned to ${typed.domain}`);
  ok(typed.domainCertain === true, "what you typed is taken as fact");

  console.log("\n-- a real job --");
  if (!match) { console.log("  SKIP no matches in the database"); }
  else {
    const j = await planOutreach({ matchId: match.id });
    ok(j.fault === null, "accepted");
    ok(j.jobTitle === match.title, `job title carried (${j.jobTitle})`);
    ok(j.speculative === false, "not speculative — there is a role");
    ok(j.company === match.company, "company taken from the match");
    ok(j.jobDescription.length > 0 === match.description.length > 0, "the ad is passed through for the drafter");
  }

  console.log("\n-- a job that has since been deleted --");
  const gone = await planOutreach({ matchId: "does-not-exist" });
  ok(Boolean(gone.fault), `refused: "${gone.fault}"`);

  console.log("\n-- the speculative email must still say what you want --");
  const vague = `Hi there,

I am interested in opportunities at your company.

I have a strong background and would love to contribute.

Can we chat?

Best,
Joshua Akinbode`;
  const f1 = mailFault(vague, { fullName: "Joshua Akinbode", jobTitle: "" });
  ok(Boolean(f1 && /never says what the candidate does or wants/i.test(f1)), `vague enquiry rejected: "${String(f1).slice(0, 60)}…"`);

  const concrete = `Hi there,

I am a front-end engineer looking for a senior React role on a product team, and I am writing on spec rather than about an advertised job.

At Adept Engineering I rebuilt the client portal in React and TypeScript, cutting load time from 4.2s to under 1s for about 3,000 monthly users.

Is anything like that coming up in the next few months, or is there someone better to ask?

Best,
Joshua Akinbode`;
  ok(mailFault(concrete, { fullName: "Joshua Akinbode", jobTitle: "" }) === null, "a concrete speculative email passes");

  console.log("\nrows created by this test:", await db.outreach.count());
}
const owner = await prisma.user.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
if (!owner) {
  console.log("  SKIP no account in the database — run: npm run account:create");
} else {
  // planOutreach reads the database through the request-scoped client, and a
  // test has no request. Say which account it runs as.
  await runAs(owner.id, main);
}

import { db } from "./db";
import { cleanDomain, deriveDomain } from "./emailfinder";
import { confirmDomain, type Org } from "./apollo";

// Everything decided before a word is drafted.
//
// This used to live inside the server action, above the AI call, which meant
// it could not be tested without spending tokens — and so it was not. The
// "company, if not from a job" path shipped broken: with no job selected it
// accepted an empty form, produced a row about nothing, and drafted an email
// with no role to name.

export type Plan = {
  matchId: string | null;
  company: string;
  domain: string;
  /** False when the domain was guessed from the company name. */
  domainCertain: boolean;
  jobTitle: string;
  jobDescription: string;
  /** No advertised role — the note has to be about what you want instead. */
  speculative: boolean;
  /** Why this cannot go ahead, in words for the person who filled the form. */
  fault: string | null;
  /** Set when the guessed domain belongs to a different company than the one
   *  being written to — the silent failure this check exists to catch. */
  domainBelongsTo: string | null;
  /** What Apollo knows about the company, when it was asked and answered. */
  org: Org | null;
};

export type PlanInput = {
  matchId?: string | null;
  company?: string;
  domain?: string;
};

export async function planOutreach(input: PlanInput): Promise<Plan> {
  const matchId = (input.matchId ?? "").trim() || null;
  let company = (input.company ?? "").trim();
  let domain = cleanDomain(input.domain ?? "");
  let jobTitle = "";
  let jobDescription = "";
  let jobUrl = "";

  if (matchId) {
    const match = await db.match.findUnique({ where: { id: matchId } });
    if (!match) {
      return blank(matchId, company, "That job is no longer in your matches. Pick another, or write on spec instead.");
    }
    company = company || match.company;
    jobTitle = match.title;
    jobDescription = match.description;
    jobUrl = match.jobUrl;
  }

  // Work out where to send it, if nothing was typed.
  let domainCertain = Boolean(domain);
  if (!domain) {
    const d = deriveDomain(company, jobUrl);
    domain = d.domain;
    domainCertain = d.certain;
  }

  // A domain guessed from the company name is a plausible string, not a fact.
  // Ask Apollo who is actually behind it — free, and the only thing that can
  // tell "lemon.io" from "lemonio.com" before an email goes to the wrong firm.
  let domainBelongsTo: string | null = null;
  let org: Org | null = null;
  if (domain && !domainCertain && company) {
    const checked = await confirmDomain(company, domain);
    domain = checked.domain;
    domainCertain = checked.certain;
    domainBelongsTo = checked.wrongCompany;
    org = checked.org;
  }

  // With no job selected, the company is the only thing the email can be
  // about. An empty form used to sail through and produce a row about nothing.
  if (!matchId && !company && !domain) {
    return blank(null, "", "Pick a job, or type the company you want to write to.");
  }
  if (!domain) {
    return blank(matchId, company, "No company domain to send to. Type it — stripe.com — and try again.");
  }

  return {
    matchId, company, domain, domainCertain, jobTitle, jobDescription,
    speculative: !jobTitle,
    fault: null,
    domainBelongsTo, org,
  };
}

function blank(matchId: string | null, company: string, fault: string): Plan {
  return {
    matchId, company, domain: "", domainCertain: false,
    jobTitle: "", jobDescription: "", speculative: true, fault,
    domainBelongsTo: null, org: null,
  };
}

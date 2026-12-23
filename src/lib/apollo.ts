// Company facts from Apollo, and a check on the domain we guessed.
//
// Apollo's free plan refuses every people endpoint — `people/match` and
// `mixed_people/search` both return 403 API_INACCESSIBLE — so none of this
// finds anybody to email. Hunter still does that.
//
// What a free plan *does* allow is `organizations/enrich`, which takes a
// domain and returns the company behind it. That is worth having for one
// specific reason: when a company's domain is not in the job URL, we guess it
// from the name, and a wrong guess is invisible. `deriveDomain("Lemon.io", "")`
// once produced lemonio.com — a plausible string, a different company's
// domain. Enrich settles it: lemon.io comes back with a record, lemonio.com
// comes back empty.
//
// Without APOLLO_API_KEY every function here returns null and the caller
// carries on exactly as before.

export type Org = {
  name: string;
  domain: string;
  industry: string | null;
  staff: number | null;
  linkedin: string | null;
  /** Apollo's tags — what the company does, in its own words. */
  keywords: string[];
};

const BASE = "https://api.apollo.io/api/v1";

/** Enrich is free but rate-limited, and a company's industry does not change
 *  between two drafts of the same email. A null entry caches a miss too, so a
 *  bad domain is not re-asked on every render. */
const cache = new Map<string, { at: number; org: Org | null }>();
const TTL_MS = 24 * 60 * 60 * 1000;

export function apolloConfigured(): boolean {
  return Boolean(process.env.APOLLO_API_KEY);
}

/** Set once Apollo has said the account is out of credits.
 *
 *  Their free allowance is monthly and small, and `organizations/enrich`
 *  spends it like anything else. When it runs out every lookup returns 422,
 *  and the only visible effect is that guessed domains stop being confirmed —
 *  which is indistinguishable from Apollo not knowing the company. Worth
 *  saying out loud once, rather than looking like the feature broke. */
let outOfCredits = false;

export function apolloOutOfCredits(): boolean {
  return outOfCredits;
}

export async function enrichCompany(domain: string): Promise<Org | null> {
  const key = process.env.APOLLO_API_KEY;
  const d = domain.trim().toLowerCase();
  if (!key || !d) return null;

  const hit = cache.get(d);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.org;

  let org: Org | null = null;
  try {
    const res = await fetch(`${BASE}/organizations/enrich?domain=${encodeURIComponent(d)}`, {
      headers: {
        Accept: "application/json",
        "Cache-Control": "no-cache",
        "x-api-key": key,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 422 || res.status === 402) {
      if (!outOfCredits) {
        outOfCredits = true;
        console.warn(
          "[jobloop] Apollo is out of credits — guessed company domains will no longer be confirmed. " +
          "Outreach still works; the domain is just marked uncertain, as it was before Apollo was added.",
        );
      }
      return null;
    }

    if (res.ok) {
      const j = (await res.json()) as { organization?: Record<string, unknown> };
      // A domain Apollo does not know returns 200 with an empty body, not 404.
      const o = j.organization;
      if (o && typeof o.name === "string") {
        org = {
          name: o.name,
          domain: typeof o.primary_domain === "string" ? o.primary_domain : d,
          industry: typeof o.industry === "string" ? o.industry : null,
          staff: typeof o.estimated_num_employees === "number" ? o.estimated_num_employees : null,
          linkedin: typeof o.linkedin_url === "string" ? o.linkedin_url : null,
          keywords: Array.isArray(o.keywords) ? o.keywords.filter((k): k is string => typeof k === "string").slice(0, 8) : [],
        };
      }
    }
  } catch {
    // Enrichment is a bonus. Never fail outreach because Apollo is down —
    // leave the cache alone so the next attempt retries rather than
    // remembering a network blip as "this company does not exist".
    return null;
  }

  cache.set(d, { at: Date.now(), org });
  return org;
}

/** Legal suffixes carry no identity — "Acme" and "Acme, Inc." are one company. */
const SUFFIX = /^(inc|llc|ltd|limited|corp|corporation|gmbh|bv|nv|sa|ag|plc|co|company|group|holdings|pc|llp|lp)$/;

/** A name as its meaningful words: "Acme, Inc." -> ["acme"]. */
function words(s: string): string[] {
  return s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !SUFFIX.test(w));
}

/** The same words run together, so "37signals" and "37 Signals" compare equal. */
function fold(s: string): string {
  return words(s).join("");
}

/** Do these two names describe the same company?
 *
 *  Deliberately strict. An earlier version asked whether either folded name
 *  contained the other, which made "Stripe" match "Striped Goods" and
 *  "Lemon.io" match "Lemonio Media" — the exact confusion this check exists to
 *  prevent, since a false match silently promotes a wrong domain to certain.
 *
 *  Two things count as the same company and nothing else does:
 *    - the folded names are equal        Acme, Inc. / Acme · 37signals / 37 Signals
 *    - one name's words begin the other  Lemon / Lemon.io */
export function sameCompany(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return false;
  if (x.join("") === y.join("")) return true;

  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((w, i) => w === long[i]);
}

export type DomainCheck = {
  /** The domain to use — Apollo's canonical one when it confirmed the guess. */
  domain: string;
  /** True once a real company has been found behind it under the right name. */
  certain: boolean;
  /** Set when Apollo knows the domain but it belongs to somebody else. */
  wrongCompany: string | null;
  org: Org | null;
};

/** Check a guessed domain against Apollo before an email is written to it.
 *
 *  Three outcomes, and the middle one is the whole point:
 *    - a company comes back under the right name  -> certain, use Apollo's domain
 *    - a *different* company comes back           -> still uncertain, and we say whose it is
 *    - nothing comes back                         -> still uncertain, unchanged
 *
 *  Never promotes a guess to certain on its own; only Apollo agreeing does that. */
export async function confirmDomain(company: string, guess: string): Promise<DomainCheck> {
  const org = await enrichCompany(guess);
  if (!org) return { domain: guess, certain: false, wrongCompany: null, org: null };

  if (sameCompany(org.name, company)) {
    return { domain: org.domain || guess, certain: true, wrongCompany: null, org };
  }
  return { domain: guess, certain: false, wrongCompany: org.name, org };
}

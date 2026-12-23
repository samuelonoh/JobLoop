// Shared plumbing for sources that run on Apify.
//
// Apify hosts the scrapers; JobLoop never scrapes a job site itself. Each run
// executes under the operator's own Apify account, so their agreement with
// Apify, and Apify's with the site, govern it.
//
//   APIFY_TOKEN=apify_api_...           default for every Apify-backed source
//   APIFY_LINKEDIN_TOKEN=...            optional, overrides it for LinkedIn
//   APIFY_INDEED_TOKEN=...              optional, overrides it for Indeed
//
// Per-source tokens matter because Apify bills per account: separate accounts
// keep one source's spending from eating another's credit, and let a source be
// switched off by removing its token alone.
//
// Nothing here runs without a token: an Apify source is skipped entirely
// rather than failing, so a missing key costs a loop nothing but that source.

const RUN_TIMEOUT_SECS = 180;

/** The token a given source should use: its own if set, else the shared one. */
export function apifyToken(source?: string): string | undefined {
  const own = source ? process.env[`APIFY_${source.toUpperCase()}_TOKEN`] : undefined;
  return (own && own.trim()) || process.env.APIFY_TOKEN || undefined;
}

export function apifyConfigured(source?: string): boolean {
  return Boolean(apifyToken(source));
}

/** An env-configured positive integer, bounded so a typo cannot order 10,000
 *  results. */
export function envLimit(key: string, fallback: number, max = 200): number {
  const n = Number(process.env[key]);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
}

/** Actor ids are written `user/name` by people and `user~name` by the API. */
export function normaliseActor(id: string): string {
  return id.replace("/", "~");
}

/** Start an actor, wait for it, and return its dataset rows.
 *
 *  `run-sync-get-dataset-items` is one request that blocks until the run ends,
 *  which suits a loop: there is nothing useful to do until the jobs arrive. */
export async function runActor(
  actor: string,
  input: Record<string, unknown>,
  source?: string,
): Promise<Record<string, unknown>[]> {
  const token = apifyToken(source);
  if (!token) return [];

  const url = `https://api.apify.com/v2/acts/${normaliseActor(actor)}/run-sync-get-dataset-items`
    + `?token=${encodeURIComponent(token)}&timeout=${RUN_TIMEOUT_SECS}&format=json&clean=true`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout((RUN_TIMEOUT_SECS + 30) * 1000),
  });
  if (!res.ok) throw new Error(`apify ${res.status}: ${(await res.text()).slice(0, 180)}`);

  const data = await res.json();
  return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
}

/** Read the first non-empty value among several possible field names.
 *
 *  Actors disagree about what to call things — jobUrl, link, url — and an
 *  actor swapped for a cheaper one should not break the source. */
export function pick(row: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
    if (v && typeof v === "object" && "name" in (v as object)) {
      const n = (v as { name?: unknown }).name;
      if (typeof n === "string" && n.trim()) return n.trim();
    }
  }
  return "";
}

/** Read a nested value by path — "title.text", "urls.indeed".
 *
 *  Actors differ not only in field names but in shape: one returns
 *  `title: "Engineer"`, another `title: { text: "Engineer" }`. Paths let a
 *  source name both without the mapping code caring which it gets. */
export function dig(row: Record<string, unknown>, ...paths: string[]): string {
  for (const path of paths) {
    let cur: unknown = row;
    for (const key of path.split(".")) {
      if (!cur || typeof cur !== "object") { cur = undefined; break; }
      cur = (cur as Record<string, unknown>)[key];
    }
    if (typeof cur === "string" && cur.trim()) return cur.trim();
    if (typeof cur === "number") return String(cur);
  }
  return "";
}

/** Strip markup and collapse whitespace, for descriptions that arrive as HTML. */
export function plain(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

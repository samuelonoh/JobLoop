// Public job boards searched by every loop, whether or not you have added the
// company yourself.
//
// Greenhouse, Lever and Ashby all publish per-company JSON and none of them
// offers a cross-company search, so the only way to search "frontend developer"
// across employers is to hold a list of board tokens and ask each one. That is
// what the aggregators do; this is our list.
//
// Companies you add on the Companies page are searched in addition to these —
// this is a floor, not a limit. Every token here was verified to return jobs.

export const SEED_BOARDS: Record<"greenhouse" | "lever" | "ashby", string[]> = {
  greenhouse: [
  "affirm", "airbnb", "airtable", "algolia", "anthropic", "asana", "betterment", "calendly",
  "carta", "checkr", "chime", "circleci", "cloudflare", "coinbase", "contentful", "databricks",
  "datadog", "discord", "dropbox", "duolingo", "elastic", "faire", "figma", "flexport",
  "getyourguide", "gitlab", "gusto", "instacart", "interdependence", "jumia", "komodohealth",
  "lyft", "mixpanel", "mongodb", "moniepoint", "netlify", "oscar", "pinterest", "reddit",
  "robinhood", "samsara", "scaleai", "sofi", "sterling", "stripe", "sumup", "thrive", "twilio",
  "vercel", "verkada", "waymo", "wolt",
  ],
  lever: [
  "contentsquare", "leverdemo", "malt", "matchgroup", "spotify", "swile", "younited",
  ],
  ashby: [
  "abridge", "baseten", "browserbase", "clerk", "cursor", "decagon", "e2b", "fireworks",
  "harvey", "hex", "linear", "modal", "neon", "notion", "openevidence", "perplexity",
  "posthog", "railway", "ramp", "render", "replit", "resend", "sierra", "supabase", "temporal",
  "vanta", "warp",
  ],
};

/** Board tokens for one provider: the seeds plus anything you added. */
export function boardsFor(ats: "greenhouse" | "lever" | "ashby", saved: string[]): string[] {
  return [...new Set([...SEED_BOARDS[ats], ...saved.map((s) => s.trim().toLowerCase())])].filter(Boolean);
}

/** A board token rendered as a company name, for boards you have not named
 *  yourself: "cockroachlabs" -> "Cockroachlabs", "trade-republic" -> "Trade Republic". */
export function prettyName(slug: string): string {
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Run an async job over a list, at most `limit` at a time.
 *
 *  These boards are free and public; hammering ~90 of them at once would be
 *  rude and tends to exhaust local sockets besides. Failures are returned as
 *  nulls so one unreachable board never sinks the batch. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<(R | null)[]> {
  const out: (R | null)[] = new Array(items.length).fill(null);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      try { out[i] = await fn(items[i]); } catch { out[i] = null; }
    }
  });
  await Promise.all(workers);
  return out;
}

// A loop run asks every source twice — once with the search term, once without
// — and these boards ignore the term anyway, filtering locally. Caching the
// response briefly means the second pass is free, and several loops running
// back to back share one fetch instead of re-asking ninety boards each.
const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; value: unknown }>();

export async function cachedBoard<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

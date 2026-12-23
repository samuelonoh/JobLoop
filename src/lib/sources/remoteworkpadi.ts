import type { JobSource, RawJob, SearchParams } from "./types";

// Remote Work Padi: a remote-jobs board whose public listings API needs no key.
//
//   https://api.remoteworkpadi.com/api/v1/public/jobs?page=1&limit=50
//
// Two things to know about this one. It is the board's own endpoint rather than
// a documented product, so it can change shape without notice — hence the
// defensive parsing below and the per-page failure tolerance. And its postings
// carry no apply link of their own; applying happens on the board's own job
// page, which is why jobUrl is built from the posting id.

const API = "https://api.remoteworkpadi.com/api/v1/public/jobs";
const SITE = "https://www.remoteworkpadi.com/remote-jobs";
const PER_PAGE = 50;        // the API caps a page at 50 whatever you ask for
const MAX_PAGES = 5;        // the whole board is 5 pages at this size

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Location arrives as an array of lowercase names, or occasionally a string. */
function readLocation(raw: unknown): string {
  const parts = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const cleaned = parts
    .map((p) => String(p).trim())
    .filter(Boolean)
    .map((p) => p.replace(/\b\w/g, (c) => c.toUpperCase()));
  return cleaned.join(", ");
}

// Note: the API ignores `search` as soon as `limit` is set, returning a full
// unfiltered page instead of saying so. Rather than send a parameter that
// quietly does nothing, pages are fetched whole and the loop's own filter
// decides relevance — which it does better anyway, matching on job title.
async function fetchPage(page: number): Promise<PadiJob[]> {
  const q = new URLSearchParams({ page: String(page), limit: String(PER_PAGE) });
  const res = await fetch(`${API}?${q}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`remoteworkpadi ${res.status}`);
  const body = (await res.json()) as { data?: { jobs?: PadiJob[] } };
  return body.data?.jobs ?? [];
}

export const remoteworkpadi: JobSource = {
  name: "remoteworkpadi",
  async search(_params: SearchParams): Promise<RawJob[]> {
    const pages = await Promise.allSettled(
      Array.from({ length: MAX_PAGES }, (_, i) => fetchPage(i + 1)),
    );

    const rows: RawJob[] = [];
    const seen = new Set<string>();
    for (const p of pages) {
      if (p.status !== "fulfilled") continue;
      for (const j of p.value) {
        const id = j._id;
        if (!id || seen.has(id)) continue;
        if (j.status && j.status !== "active") continue;
        seen.add(id);
        rows.push({
          jobUrl: `${SITE}/${id}`,
          title: (j.title ?? "").trim(),
          company: (j.companyName ?? "").trim(),
          // Every posting here is remote; the location field names who may
          // apply from where. Saying both keeps the remote filter and the
          // place filter working on the same string.
          location: ((w) => (w ? `Remote — ${w}` : "Remote"))(readLocation(j.location)),
          description: stripHtml(j.description ?? "").slice(0, 4000),
          source: "remoteworkpadi",
        });
      }
    }
    return rows.filter((r) => r.title);
  },
};

type PadiJob = {
  _id?: string;
  title?: string;
  companyName?: string;
  location?: unknown;
  description?: string;
  status?: string;
};

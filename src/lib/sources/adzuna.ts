import type { JobSource, RawJob, SearchParams } from "./types";

// Adzuna: the one source here that covers ordinary, non-remote local jobs.
// Free tier, but it needs credentials: https://developer.adzuna.com
//
//   ADZUNA_APP_ID=...
//   ADZUNA_APP_KEY=...
//   ADZUNA_COUNTRY=gb            # or several: "gb,za,us"
//
// Adzuna is country-scoped — every request names one country — so searching
// more than one means one request each. Countries it does not run in return an
// error rather than an empty list, which `adzunaCheck` reports plainly instead
// of letting a loop quietly find nothing.

const DEFAULT_COUNTRY = "gb";

export function adzunaCountries(): string[] {
  return (process.env.ADZUNA_COUNTRY || DEFAULT_COUNTRY)
    .split(",")
    .map((c) => c.trim().toLowerCase())
    .filter((c) => /^[a-z]{2}$/.test(c));
}

export function adzunaConfigured(): boolean {
  return Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY);
}

function buildUrl(country: string, params: SearchParams, page = 1): string {
  const q = new URLSearchParams({
    app_id: process.env.ADZUNA_APP_ID ?? "",
    app_key: process.env.ADZUNA_APP_KEY ?? "",
    results_per_page: "50",
    "content-type": "application/json",
  });
  const what = params.keywords.split(",")[0]?.trim();
  if (what) q.set("what", what);
  if (params.location) q.set("where", params.location);
  // Adzuna has no remote flag; asking for the word is the best it offers, and
  // the loop's own filter enforces remote-only afterwards anyway.
  if (params.remoteOnly && !params.location) q.set("what_or", "remote");
  return `https://api.adzuna.com/v1/api/jobs/${country}/search/${page}?${q}`;
}

/** Try each configured country and say what happened. Used by setup checks so
 *  a wrong key or an unsupported country is visible, not silent. */
export async function adzunaCheck(): Promise<{ country: string; ok: boolean; detail: string }[]> {
  if (!adzunaConfigured()) {
    return [{ country: "-", ok: false, detail: "ADZUNA_APP_ID / ADZUNA_APP_KEY not set in .env" }];
  }
  return Promise.all(adzunaCountries().map(async (country) => {
    try {
      const res = await fetch(buildUrl(country, { keywords: "", location: "", remoteOnly: false }));
      if (res.status === 401 || res.status === 403) return { country, ok: false, detail: "credentials rejected" };
      if (!res.ok) return { country, ok: false, detail: `Adzuna does not serve "${country}" (HTTP ${res.status})` };
      const d = (await res.json()) as { count?: number; results?: unknown[] };
      return { country, ok: true, detail: `${d.count ?? d.results?.length ?? 0} jobs available` };
    } catch (e) {
      return { country, ok: false, detail: (e as Error).message };
    }
  }));
}

export const adzuna: JobSource = {
  name: "adzuna",
  async search(params: SearchParams): Promise<RawJob[]> {
    if (!adzunaConfigured()) return [];

    const batches = await Promise.allSettled(
      adzunaCountries().map(async (country) => {
        const res = await fetch(buildUrl(country, params));
        if (!res.ok) throw new Error(`adzuna ${country} ${res.status}`);
        const data = (await res.json()) as { results?: AdzunaJob[] };
        return data.results ?? [];
      }),
    );

    const out: RawJob[] = [];
    for (const b of batches) {
      if (b.status !== "fulfilled") continue;
      for (const j of b.value) {
        if (!j.redirect_url) continue;
        out.push({
          jobUrl: j.redirect_url,
          title: j.title ?? "",
          company: j.company?.display_name ?? "",
          location: j.location?.display_name ?? "",
          description: (j.description ?? "").slice(0, 4000),
          source: "adzuna",
        });
      }
    }
    return out;
  },
};

type AdzunaJob = {
  redirect_url?: string;
  title?: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
  description?: string;
};

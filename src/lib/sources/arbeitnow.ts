import type { JobSource, RawJob, SearchParams } from "./types";

// Arbeitnow: free public job-board API, no key required.
// Returns a recent cross-board feed; we filter by keyword client-side.
// https://www.arbeitnow.com/api/job-board-api
const ENDPOINT = "https://www.arbeitnow.com/api/job-board-api";

function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export const arbeitnow: JobSource = {
  name: "arbeitnow",
  async search({ keywords, remoteOnly }: SearchParams): Promise<RawJob[]> {
    const res = await fetch(ENDPOINT, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`arbeitnow ${res.status}`);
    const data = (await res.json()) as { data?: ArbeitnowJob[] };

    const terms = keywords.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
    const matches = (j: ArbeitnowJob) => {
      if (terms.length === 0) return true;
      const hay = `${j.title} ${(j.tags ?? []).join(" ")} ${j.description ?? ""}`.toLowerCase();
      return terms.some((t) => hay.includes(t));
    };

    return (data.data ?? [])
      .filter((j) => matches(j) && (!remoteOnly || j.remote))
      .map((j) => ({
        jobUrl: j.url,
        title: j.title,
        company: j.company_name ?? "",
        location: j.location || (j.remote ? "Remote" : ""),
        description: stripHtml(j.description ?? "").slice(0, 4000),
        source: "arbeitnow",
      }));
  },
};

type ArbeitnowJob = {
  url: string;
  title: string;
  company_name?: string;
  location?: string;
  remote?: boolean;
  description?: string;
  tags?: string[];
};

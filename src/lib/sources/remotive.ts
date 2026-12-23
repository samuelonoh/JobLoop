import type { JobSource, RawJob, SearchParams } from "./types";

// Remotive: free public remote-jobs API, no key required.
// https://remotive.com/api/remote-jobs
const ENDPOINT = "https://remotive.com/api/remote-jobs";

function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export const remotive: JobSource = {
  name: "remotive",
  async search({ keywords }: SearchParams): Promise<RawJob[]> {
    // Remotive takes one search string; use the first keyword phrase.
    const search = keywords.split(",")[0]?.trim() ?? "";
    const url = `${ENDPOINT}?search=${encodeURIComponent(search)}&limit=50`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`remotive ${res.status}`);
    const data = (await res.json()) as { jobs?: RemotiveJob[] };
    return (data.jobs ?? []).map((j) => ({
      jobUrl: j.url,
      title: j.title,
      company: j.company_name ?? "",
      location: j.candidate_required_location ?? "Remote",
      description: stripHtml(j.description ?? "").slice(0, 4000),
      source: "remotive",
    }));
  },
};

type RemotiveJob = {
  url: string;
  title: string;
  company_name?: string;
  candidate_required_location?: string;
  description?: string;
};

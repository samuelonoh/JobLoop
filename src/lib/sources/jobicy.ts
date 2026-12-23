import type { JobSource, RawJob, SearchParams } from "./types";

// Jobicy: free remote-jobs API, no key. All listings are remote.
// Filters by tag (first keyword phrase). https://jobicy.com/api/v2/remote-jobs
const ENDPOINT = "https://jobicy.com/api/v2/remote-jobs";

function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export const jobicy: JobSource = {
  name: "jobicy",
  async search({ keywords }: SearchParams): Promise<RawJob[]> {
    const tag = keywords.split(",")[0]?.trim() ?? "";
    const q = new URLSearchParams({ count: "50" });
    if (tag) q.set("tag", tag);
    const res = await fetch(`${ENDPOINT}?${q}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`jobicy ${res.status}`);
    const data = (await res.json()) as { jobs?: JobicyJob[] };
    return (data.jobs ?? []).map((j) => ({
      jobUrl: j.url,
      title: j.jobTitle,
      company: j.companyName ?? "",
      location: j.jobGeo || "Remote",
      description: stripHtml(j.jobExcerpt ?? j.jobDescription ?? "").slice(0, 4000),
      source: "jobicy",
    }));
  },
};

type JobicyJob = {
  url: string;
  jobTitle: string;
  companyName?: string;
  jobGeo?: string;
  jobExcerpt?: string;
  jobDescription?: string;
};

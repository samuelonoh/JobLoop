import type { JobSource, RawJob, SearchParams } from "./types";

// Himalayas: free remote-jobs API, no key. All listings are remote.
// Filters by keyword client-side. https://himalayas.app/jobs/api
const ENDPOINT = "https://himalayas.app/jobs/api";

function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export const himalayas: JobSource = {
  name: "himalayas",
  async search({ keywords }: SearchParams): Promise<RawJob[]> {
    const res = await fetch(`${ENDPOINT}?limit=50`, {
      headers: { Accept: "application/json", "User-Agent": "JobLoop/0.1 (+personal job search)" },
    });
    if (!res.ok) throw new Error(`himalayas ${res.status}`);
    const data = (await res.json()) as { jobs?: HimalayasJob[] };

    const terms = keywords.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
    const matches = (j: HimalayasJob) => {
      if (terms.length === 0) return true;
      const hay = `${j.title} ${(j.categories ?? []).join(" ")} ${j.excerpt ?? ""}`.toLowerCase();
      return terms.some((t) => hay.includes(t));
    };

    return (data.jobs ?? []).filter(matches).map((j) => ({
      jobUrl: j.applicationLink || j.guid || "",
      title: j.title,
      company: j.companyName ?? "",
      location: (j.locationRestrictions ?? []).join(", ") || "Remote",
      description: stripHtml(j.description ?? j.excerpt ?? "").slice(0, 4000),
      source: "himalayas",
    }));
  },
};

type HimalayasJob = {
  title: string;
  companyName?: string;
  excerpt?: string;
  description?: string;
  applicationLink?: string;
  guid?: string;
  categories?: string[];
  locationRestrictions?: string[];
};

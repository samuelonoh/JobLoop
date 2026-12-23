import type { JobSource, RawJob, SearchParams } from "./types";

// RemoteOK: free remote-jobs API, no key (requires a User-Agent). All remote.
// First array element is metadata; filter by keyword client-side.
// https://remoteok.com/api
const ENDPOINT = "https://remoteok.com/api";

function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export const remoteok: JobSource = {
  name: "remoteok",
  async search({ keywords }: SearchParams): Promise<RawJob[]> {
    const res = await fetch(ENDPOINT, {
      headers: { "User-Agent": "JobLoop/0.1 (+personal job search)", Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`remoteok ${res.status}`);
    const raw = (await res.json()) as RemoteOkJob[];
    const jobs = Array.isArray(raw) ? raw.filter((j) => j.id && j.position) : [];

    const terms = keywords.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
    const matches = (j: RemoteOkJob) => {
      if (terms.length === 0) return true;
      const hay = `${j.position} ${(j.tags ?? []).join(" ")}`.toLowerCase();
      return terms.some((t) => hay.includes(t));
    };

    return jobs.filter(matches).map((j) => ({
      jobUrl: j.url || j.apply_url || "",
      title: j.position ?? "",
      company: j.company ?? "",
      location: j.location || "Remote",
      description: stripHtml(j.description ?? "").slice(0, 4000),
      source: "remoteok",
    }));
  },
};

type RemoteOkJob = {
  id?: string;
  position?: string;
  company?: string;
  location?: string;
  url?: string;
  apply_url?: string;
  description?: string;
  tags?: string[];
};

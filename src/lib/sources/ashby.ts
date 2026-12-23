import type { JobSource, RawJob, SearchParams } from "./types";
import { db } from "../db";
import { boardsFor, prettyName, mapLimit, cachedBoard } from "./seed-boards";

// Ashby: public per-company job board JSON, no key — the same arrangement as
// Greenhouse and Lever, and increasingly what newer companies run on.
// https://api.ashbyhq.com/posting-api/job-board/{slug}
//
// It is the richest of the three: every posting carries a plain-text
// description, a real applyUrl, and an explicit isRemote flag, so nothing has
// to be inferred from the location string.

export const ashby: JobSource = {
  name: "ashby",
  async search({ keywords, remoteOnly }: SearchParams): Promise<RawJob[]> {
    // Every seeded board, plus any company you added yourself. Without the
    // seeds this source only worked once you had named a company, which meant
    // a search for a job title never reached these boards at all.
    const saved = await db.company.findMany({ where: { ats: "ashby" } });
    const named = new Map(saved.map((c) => [c.slug.trim().toLowerCase(), c.name]));
    const slugs = boardsFor("ashby", [...named.keys()]);
    const companies = slugs.map((slug) => ({ slug, name: named.get(slug) ?? prettyName(slug) }));

    const terms = keywords.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
    const batches = await mapLimit(companies, 10, (c) => cachedBoard(`ashby:${c.slug}`, async () => {
        const res = await fetch(
          `https://api.ashbyhq.com/posting-api/job-board/${c.slug}?includeCompensation=false`,
          { headers: { Accept: "application/json" } },
        );
        if (!res.ok) throw new Error(`ashby ${c.slug} ${res.status}`);
        const data = (await res.json()) as { jobs?: AshbyJob[] };
      return (data.jobs ?? []).map((j) => ({ job: j, company: c.name }));
    }));

    const rows: RawJob[] = [];
    for (const b of batches) {
      if (!b) continue;                 // that board was unreachable this run
      for (const { job, company } of b) {
        if (job.isListed === false) continue;
        // Ashby states remoteness outright rather than leaving it in the text.
        if (remoteOnly && !job.isRemote && !/remote/i.test(job.location ?? "")) continue;
        // Match on title + department, as with the other boards: matching the
        // whole description is too loose to be useful.
        const hay = `${job.title ?? ""} ${job.department ?? ""} ${job.team ?? ""}`.toLowerCase();
        if (terms.length && !terms.some((t) => hay.includes(t))) continue;

        rows.push({
          jobUrl: job.applyUrl || job.jobUrl || "",
          title: job.title ?? "",
          company,
          location: job.location || (job.isRemote ? "Remote" : ""),
          description: (job.descriptionPlain ?? "").slice(0, 4000),
          source: "ashby",
        });
      }
    }
    return rows.filter((r) => r.jobUrl);
  },
};

type AshbyJob = {
  title?: string;
  department?: string;
  team?: string;
  location?: string;
  isRemote?: boolean;
  isListed?: boolean;
  jobUrl?: string;
  applyUrl?: string;
  descriptionPlain?: string;
};

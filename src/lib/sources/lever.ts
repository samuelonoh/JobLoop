import type { JobSource, RawJob, SearchParams } from "./types";
import { db } from "../db";
import { boardsFor, prettyName, mapLimit, cachedBoard } from "./seed-boards";

// Lever: public per-company postings JSON, no key. One board per target company.
// https://api.lever.co/v0/postings/{slug}?mode=json

function clean(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export const lever: JobSource = {
  name: "lever",
  async search({ keywords, remoteOnly }: SearchParams): Promise<RawJob[]> {
    // Every seeded board, plus any company you added yourself. Without the
    // seeds this source only worked once you had named a company, which meant
    // a search for a job title never reached these boards at all.
    const saved = await db.company.findMany({ where: { ats: "lever" } });
    const named = new Map(saved.map((c) => [c.slug.trim().toLowerCase(), c.name]));
    const slugs = boardsFor("lever", [...named.keys()]);
    const companies = slugs.map((slug) => ({ slug, name: named.get(slug) ?? prettyName(slug) }));

    const terms = keywords.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
    const batches = await mapLimit(companies, 10, (c) => cachedBoard(`lever:${c.slug}`, async () => {
        const res = await fetch(`https://api.lever.co/v0/postings/${c.slug}?mode=json`, {
          headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`lever ${c.slug} ${res.status}`);
        const data = (await res.json()) as LeverJob[];
      return (Array.isArray(data) ? data : []).map((j) => ({ job: j, company: c.name }));
    }));

    const rows: RawJob[] = [];
    for (const b of batches) {
      if (!b) continue;                 // that board was unreachable this run
      for (const { job, company } of b) {
        const loc = job.categories?.location ?? "";
        if (remoteOnly && !/remote/i.test(`${loc} ${job.workplaceType ?? ""}`)) continue;
        const desc = job.descriptionPlain || clean(job.description ?? "");
        // Match on title + team only (not full JD) for precision.
        const hay = `${job.text} ${job.categories?.team ?? ""}`.toLowerCase();
        if (terms.length && !terms.some((t) => hay.includes(t))) continue;
        rows.push({
          jobUrl: job.hostedUrl,
          title: job.text,
          company,
          location: loc || "Remote",
          description: desc.slice(0, 4000),
          source: "lever",
        });
      }
    }
    return rows;
  },
};

type LeverJob = {
  text: string;
  hostedUrl: string;
  workplaceType?: string;
  categories?: { location?: string; team?: string; commitment?: string };
  description?: string;
  descriptionPlain?: string;
};

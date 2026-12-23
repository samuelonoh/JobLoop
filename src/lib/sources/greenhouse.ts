import type { JobSource, RawJob, SearchParams } from "./types";
import { db } from "../db";
import { boardsFor, prettyName, mapLimit, cachedBoard } from "./seed-boards";

// Greenhouse: public per-company job board JSON, no key. One board per target
// company (added on the Companies page). LoopCV-style "hidden career pages".
// https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true

function decode(s: string): string {
  return s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
}
function clean(html: string): string {
  return decode(html).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export const greenhouse: JobSource = {
  name: "greenhouse",
  async search({ keywords, remoteOnly }: SearchParams): Promise<RawJob[]> {
    // Every seeded board, plus any company you added yourself. Without the
    // seeds this source only worked once you had named a company, which meant
    // a search for a job title never reached these boards at all.
    const saved = await db.company.findMany({ where: { ats: "greenhouse" } });
    const named = new Map(saved.map((c) => [c.slug.trim().toLowerCase(), c.name]));
    const slugs = boardsFor("greenhouse", [...named.keys()]);
    const companies = slugs.map((slug) => ({ slug, name: named.get(slug) ?? prettyName(slug) }));

    const terms = keywords.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
    const batches = await mapLimit(companies, 10, (c) => cachedBoard(`greenhouse:${c.slug}`, async () => {
        const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${c.slug}/jobs?content=true`, {
          headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`greenhouse ${c.slug} ${res.status}`);
        const data = (await res.json()) as { jobs?: GhJob[] };
      return (data.jobs ?? []).map((j) => ({ job: j, company: c.name }));
    }));

    const rows: RawJob[] = [];
    for (const b of batches) {
      if (!b) continue;                 // that board was unreachable this run
      for (const { job, company } of b) {
        const loc = job.location?.name ?? "";
        if (remoteOnly && !/remote/i.test(loc)) continue;
        // Match on title + department only — matching full JD text is too loose
        // (an Account Executive JD mentioning "backend" would wrongly match).
        const depts = (job.departments ?? []).map((d) => d.name ?? "").join(" ");
        const hay = `${job.title} ${depts}`.toLowerCase();
        if (terms.length && !terms.some((t) => hay.includes(t))) continue;
        rows.push({
          jobUrl: job.absolute_url,
          title: job.title,
          company: job.company_name || company,
          location: loc || "Remote",
          description: clean(job.content ?? "").slice(0, 4000),
          source: "greenhouse",
        });
      }
    }
    return rows;
  },
};

type GhJob = {
  absolute_url: string;
  title: string;
  company_name?: string;
  location?: { name?: string };
  content?: string;
  departments?: { name?: string }[];
};

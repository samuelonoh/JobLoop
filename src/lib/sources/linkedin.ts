import type { JobSource, RawJob, SearchParams } from "./types";
import { apifyConfigured, envLimit, normaliseActor, pick, plain, runActor } from "./apify";

// LinkedIn, via Apify.
//
// LinkedIn publishes no job API and its terms forbid scraping it directly, so
// this source scrapes nothing itself: it calls an Apify actor, which runs under
// the operator's own Apify account.
//
//   APIFY_TOKEN=apify_api_...                shared with every Apify source
//   APIFY_LINKEDIN_ACTOR=curious_coder~linkedin-jobs-scraper
//   APIFY_LINKEDIN_ROWS=50

const DEFAULT_ACTOR = "curious_coder~linkedin-jobs-scraper";

export function linkedinConfigured(): boolean {
  return apifyConfigured("linkedin");
}

function actorId(): string {
  return normaliseActor(process.env.APIFY_LINKEDIN_ACTOR || DEFAULT_ACTOR);
}

/** Actors take different inputs for the same question, so the loop's search is
 *  translated into whichever shape the configured actor expects. */
function buildInput(actor: string, params: SearchParams): Record<string, unknown> {
  const titles = params.keywords.split(",").map((k) => k.trim()).filter(Boolean);
  const keywords = titles.join(" OR ") || "developer";
  const rows = envLimit("APIFY_LINKEDIN_ROWS", 50);

  // curious_coder takes a single query plus plain filters — but it has no
  // remote option, and its rows carry only a location string ("New York, NY"),
  // never a remote flag. Asking it for remote work therefore has to happen on
  // LinkedIn's side, through the search URL it accepts: f_WT=2 is LinkedIn's
  // own code for Remote. Without this, a remote-only loop threw away ~95% of
  // what it had just paid to fetch.
  // LinkedIn's own filter codes, so the search is narrowed at their end
  // rather than by throwing away rows we already paid for.
  //   f_WT  1 on-site · 2 remote · 3 hybrid
  //   f_TPR r<seconds> — how recently it was posted
  //   f_EA  easy-apply only
  const WT: Record<string, string> = { remote: "2", hybrid: "3", onsite: "1" };
  const days = params.postedWithin && params.postedWithin > 0 ? params.postedWithin : 7;
  const tpr = `r${days * 86400}`;

  if (actor.includes("curious_coder")) {
    const input: Record<string, unknown> = {
      limitPerSource: rows,
      // A separate scrape per job: slower and billed, and the company name
      // already arrives with the posting.
      scrapeCompany: false,
    };
    if (params.maxApplicants && params.maxApplicants <= 10) input.under10Applicants = true;

    const wt = WT[params.workplace ?? ""] ?? (params.remoteOnly ? "2" : "");
    if (wt) {
      // The actor has no workplace option of its own and its rows carry only a
      // location string, never a remote flag — so this has to be asked of
      // LinkedIn directly, through the search URL the actor accepts.
      const q = new URLSearchParams({ keywords, f_WT: wt, f_TPR: tpr });
      if (params.location) q.set("location", params.location);
      input.urls = [`https://www.linkedin.com/jobs/search/?${q}`];
      // Leave our filters alone; rewriting the URL would drop them.
      input.autoConvertToAiSearch = false;
    } else {
      input.keywords = keywords;
      input.datePosted = days <= 1 ? "past24Hours" : days <= 7 ? "pastWeek" : "pastMonth";
      input.autoConvertToAiSearch = true;
      if (params.location) input.location = params.location;
    }
    return input;
  }

  // bebity / valig style: arrays and LinkedIn's own filter codes.
  const input: Record<string, unknown> = {
    titles: titles.length ? titles : ["developer"],
    rows,
    publishedAt: tpr,
  };
  if (params.location) input.locations = [params.location];
  const wt = params.workplace || (params.remoteOnly ? "remote" : "");
  if (wt) input.workTypes = [wt[0].toUpperCase() + wt.slice(1)];
  if (params.maxApplicants && params.maxApplicants <= 10) input.under10Applicants = true;
  return input;
}

export const linkedin: JobSource = {
  name: "linkedin",
  paid: true,
  label: "LinkedIn",
  costNote: "one Apify run per search",
  configured: linkedinConfigured,
  // LinkedIn is the only board with an applicant count to filter on.
  filters: ["location", "workplace", "posted", "applicants", "jobType"],

  async search(params: SearchParams): Promise<RawJob[]> {
    if (!linkedinConfigured()) return [];

    let rows: Record<string, unknown>[] = [];
    try {
      rows = await runActor(actorId(), buildInput(actorId(), params), "linkedin");
    } catch (e) {
      // A paid run that fails must not take the whole loop down with it.
      console.error("[jobloop] linkedin via apify failed:", (e as Error).message);
      return [];
    }

    const out: RawJob[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      const jobUrl = pick(r, "jobUrl", "link", "url", "jobPostingUrl", "applyUrl");
      const title = pick(r, "title", "jobTitle", "position");
      if (!jobUrl || !title || seen.has(jobUrl)) continue;
      seen.add(jobUrl);

      const city = pick(r, "location", "jobLocation", "formattedLocation");
      out.push({
        jobUrl,
        title,
        company: pick(r, "companyName", "company", "companyTitle", "organization"),
        // LinkedIn's location is the employer's base even on a remote role — a
        // job filtered by f_WT=2 still comes back saying "New York, NY". The
        // search already guaranteed remoteness, so say so here; otherwise the
        // loop's own remote filter throws away what we just paid to fetch.
        // LinkedIn's location is the employer's base even on a remote role — a
        // job filtered by f_WT=2 still comes back saying "New York, NY". The
        // search already settled the workplace type, so state it here;
        // otherwise the loop's own filter throws away what we paid to fetch.
        location: ((want) =>
          want && want !== "onsite"
            ? (city ? `${want === "hybrid" ? "Hybrid" : "Remote"} — ${city}` : want === "hybrid" ? "Hybrid" : "Remote")
            : city
        )(params.workplace || (params.remoteOnly ? "remote" : "")),
        description: plain(pick(r, "descriptionText", "description", "jobDescription", "descriptionHtml")).slice(0, 4000),
        source: "linkedin",
      });
    }
    return out;
  },
};

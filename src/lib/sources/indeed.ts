import type { JobSource, RawJob, SearchParams } from "./types";
import { apifyConfigured, dig, envLimit, plain, runActor } from "./apify";
import { indeedCountries } from "./indeed-countries";

// Indeed, via Apify.
//
//   APIFY_TOKEN=apify_api_...                 shared with every Apify source
//   APIFY_INDEED_ACTOR=kaix~indeed-scraper
//   APIFY_INDEED_COUNTRY=US,GB                only used when the loop names no
//                                             place; one actor run per country
//   APIFY_INDEED_ROWS=50
//
// Unlike LinkedIn, this actor has a real `remote` filter and its own job-type
// and recency options, so the loop's settings are honoured at the source
// instead of being filtered out afterwards.

const DEFAULT_ACTOR = "kaix~indeed-scraper";


export function indeedConfigured(): boolean {
  return apifyConfigured("indeed");
}

function actorId(): string {
  return process.env.APIFY_INDEED_ACTOR || DEFAULT_ACTOR;
}



/** The loop's own job-type wording, in the actor's spelling. */
const JOB_TYPE: Record<string, string> = {
  "full-time": "fulltime",
  "part-time": "parttime",
  contract: "contract",
  internship: "internship",
};

function buildInput(actor: string, params: SearchParams, country: string): Record<string, unknown> {
  const terms = params.keywords.split(",").map((k) => k.trim()).filter(Boolean);
  const query = terms.join(" OR ") || "developer";
  const rows = envLimit("APIFY_INDEED_ROWS", 50);

  // Indeed only offers a few recency windows, so the loop's figure is rounded
  // up to the nearest it supports rather than silently ignored.
  const FROM_DAYS = [1, 3, 7, 14];
  const days = params.postedWithin && params.postedWithin > 0 ? params.postedWithin : 7;
  const fromDays = String(FROM_DAYS.find((d) => d >= days) ?? 14);
  const workplace = params.workplace || (params.remoteOnly ? "remote" : "");

  // kaix: a single keyword plus explicit filters, workplace included.
  if (actor.includes("kaix")) {
    const input: Record<string, unknown> = {
      keyword: query,
      country,
      maxItems: rows,
      sort: "date",            // a loop wants what is new, not what ranks best
      fromDays,
      searchMode: "detailed",  // includes the description, which scoring needs
    };
    if (params.location) input.location = params.location;
    // Indeed knows remote and hybrid; on-site is the absence of both.
    if (workplace === "remote" || workplace === "hybrid") input.remote = workplace;
    if (params.employmentType && JOB_TYPE[params.employmentType]) {
      input.jobType = JOB_TYPE[params.employmentType];
    }
    return input;
  }

  // curious_coder: query + country, no remote option of its own.
  if (actor.includes("curious_coder")) {
    const input: Record<string, unknown> = {
      query: workplace ? `${query} ${workplace}` : query,
      country: country.toLowerCase(),
      count: rows,
      postedWithinDays: fromDays,
    };
    if (params.location) input.location = params.location;
    return input;
  }

  // misceres style.
  const input: Record<string, unknown> = {
    position: query,
    country,
    maxItemsPerSearch: rows,
    parseCompanyDetails: false,
    saveOnlyUniqueItems: true,
  };
  if (params.location) input.location = params.location;
  // Those actors have no remote flag; Indeed's own keyword is the next best
  // thing, and the loop filter still checks afterwards.
  else if (workplace === "remote") input.location = "Remote";
  return input;
}

export const indeed: JobSource = {
  name: "indeed",
  paid: true,
  label: "Indeed",
  costNote: "one Apify run per search",
  configured: indeedConfigured,
  filters: ["location", "workplace", "posted", "jobType"],

  async search(params: SearchParams): Promise<RawJob[]> {
    if (!indeedConfigured()) return [];

    // Indeed is one site per country, so the loop's own location decides which
    // — searching the wrong country looks identical to finding nothing.
    const countries = indeedCountries(params.location, process.env.APIFY_INDEED_COUNTRY ?? "");
    const runs = await Promise.allSettled(
      countries.map((c) => runActor(actorId(), buildInput(actorId(), params, c), "indeed")),
    );
    const rows: Record<string, unknown>[] = [];
    for (const r of runs) {
      if (r.status === "fulfilled") rows.push(...r.value);
      // A paid run that fails must not take the whole loop down with it.
      else console.error("[jobloop] indeed via apify failed:", String(r.reason).slice(0, 140));
    }

    const out: RawJob[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      // Actors return these either flat or nested — kaix nests almost
      // everything — so each value names both spellings.
      const jobUrl = dig(r, "urls.indeed", "urls.external", "jobUrl", "url", "link", "applyUrl");
      const title = dig(r, "title.text", "positionName", "title", "jobTitle", "position");
      if (!jobUrl || !title || seen.has(jobUrl)) continue;
      seen.add(jobUrl);

      const city = dig(r, "location.formattedShort", "location.formatted", "location.city", "location", "jobLocation");
      const arrangement = dig(r, "workArrangement.type", "workArrangement", "meta.workSetting");
      const want = params.workplace || (params.remoteOnly ? "remote" : "");
      // The search already settled the workplace type, so state it while
      // keeping the city for the location filter — Indeed prints the office.
      const said = /remote/i.test(`${arrangement} ${city}`) ? "Remote"
        : /hybrid/i.test(`${arrangement} ${city}`) ? "Hybrid"
        : want === "hybrid" ? "Hybrid" : want === "remote" ? "Remote" : "";
      out.push({
        jobUrl,
        title,
        company: dig(r, "company.name", "company", "companyName", "employer"),
        location: said ? (city && !new RegExp(said, "i").test(city) ? `${said} — ${city}` : city || said) : city,
        description: plain(dig(r, "description.text", "description.html", "description", "snippet", "descriptionText")).slice(0, 4000),
        source: "indeed",
      });
    }
    return out;
  },
};

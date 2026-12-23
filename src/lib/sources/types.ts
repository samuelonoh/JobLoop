// A normalized job from any source feed.
export type RawJob = {
  jobUrl: string;
  title: string;
  company: string;
  location: string;
  description: string;
  source: string;
};

export type SearchParams = {
  keywords: string;
  location: string;
  remoteOnly: boolean;
  /** Advanced loop settings. A source that can filter on these natively should
   *  do so — it is cheaper and more accurate than discarding rows afterwards.
   *  Sources that cannot simply ignore them; the loop filter still applies. */
  employmentType?: string;
  seniority?: string;
  /** remote | hybrid | onsite, or "" for no preference. */
  workplace?: string;
  /** Only postings this many days old or newer. 0 means any age. */
  postedWithin?: number;
  /** Cap on applicants already in. 0 means no cap; only LinkedIn offers it. */
  maxApplicants?: number;
};

/** A filter a source can actually act on. The UI asks for exactly these and
 *  nothing else, so a board is never shown a control it would ignore. */
export type SourceFilter = "workplace" | "posted" | "applicants" | "jobType" | "location";

export type JobSource = {
  name: string;
  search(params: SearchParams): Promise<RawJob[]>;

  /** Costs real money every time it runs.
   *
   *  Scheduled loops never touch these — a daily schedule would quietly spend
   *  money on days you are not even applying. They run only when you ask for
   *  them by name, on a manual run. */
  paid?: boolean;
  /** What one run costs. Maintainer-facing only — never shown in the product.
   *  Billing is the operator's concern; someone searching for work should see
   *  a source they can search, not a price tag. */
  costNote?: string;
  /** Human name for buttons and labels. Falls back to `name`. */
  label?: string;
  /** Whether this source can actually run — usually "is its key set?".
   *  A source that answers false is hidden rather than offered and then failing. */
  configured?: () => boolean;
  /** Which filters this source honours, for the run dialog to offer. */
  filters?: SourceFilter[];
};

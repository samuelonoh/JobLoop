import type { JobSource } from "./types";
import { remotive } from "./remotive";
import { adzuna } from "./adzuna";
import { arbeitnow } from "./arbeitnow";
import { jobicy } from "./jobicy";
import { remoteok } from "./remoteok";
import { himalayas } from "./himalayas";
import { greenhouse } from "./greenhouse";
import { lever } from "./lever";
import { ashby } from "./ashby";
import { remoteworkpadi } from "./remoteworkpadi";
import { linkedin } from "./linkedin";
import { indeed } from "./indeed";

// All enabled job sources. Add more adapters here.
export const sources: JobSource[] = [remotive, adzuna, arbeitnow, jobicy, remoteok, himalayas, greenhouse, lever, ashby, remoteworkpadi, linkedin, indeed];
export type { RawJob, SearchParams, JobSource } from "./types";

/** Sources that cost money per run, and so are never used by a schedule. */
export const paidSources = sources.filter((s) => s.paid);
export const freeSources = sources.filter((s) => !s.paid);

/** Paid sources that are actually usable right now, for the UI to offer. */
export function availablePaidSources() {
  return paidSources
    .filter((s) => s.configured?.() ?? true)
    .map((s) => ({
      name: s.name,
      label: s.label ?? s.name,
      costNote: s.costNote ?? "",
      filters: s.filters ?? [],
    }));
}

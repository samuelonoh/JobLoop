// Live validation of an ATS board token — returns the current job count,
// or null if the board doesn't exist / can't be reached (bad slug).
export async function checkBoard(ats: string, slug: string): Promise<number | null> {
  const s = slug.trim().toLowerCase();
  if (!s) return null;
  try {
    if (ats === "greenhouse") {
      const r = await fetch(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs`, { headers: { Accept: "application/json" } });
      if (!r.ok) return null;
      const d = (await r.json()) as { jobs?: unknown[] };
      return Array.isArray(d.jobs) ? d.jobs.length : null;
    }
    if (ats === "ashby") {
      const r = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${s}`, { headers: { Accept: "application/json" } });
      if (!r.ok) return null;
      const d = (await r.json()) as { jobs?: unknown[] };
      return Array.isArray(d.jobs) ? d.jobs.length : null;
    }
    if (ats === "lever") {
      const r = await fetch(`https://api.lever.co/v0/postings/${s}?mode=json`, { headers: { Accept: "application/json" } });
      if (!r.ok) return null;
      const d = await r.json();
      return Array.isArray(d) ? d.length : null;
    }
  } catch {
    return null;
  }
  return null;
}

export type BoardHit = { ats: "greenhouse" | "lever" | "ashby"; slug: string; jobCount: number };

/** Slug candidates for a company name, best guess first.
 *  "Match Group, Inc." -> matchgroup, match-group, match */
export function slugCandidates(name: string): string[] {
  // "Inc"/"Ltd" are never in a board token. "Group"/"Labs"/"Technologies"
  // usually ARE part of it ("matchgroup"), so they are only dropped as a
  // fallback guess, never from the first candidate.
  const LEGAL = /\b(inc|llc|l\.l\.c|ltd|limited|corp|corporation|gmbh|plc|pty|bv|nv|ag|sa|co)\b/g;
  const DESCRIPTIVE = /\b(labs?|technologies|technology|group|holdings|software|solutions|systems|digital|studio|studios)\b/g;

  const words = (src: string) =>
    src.toLowerCase()
      .replace(/[\u2019']/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

  const kept = words(name.toLowerCase().replace(LEGAL, " "));
  const core = words(name.toLowerCase().replace(LEGAL, " ").replace(DESCRIPTIVE, " "));
  if (!kept.length) return [];

  const out = [
    kept.join(""),                  // matchgroup
    kept.join("-"),                 // match-group
    core.join("") || kept[0],       // match
    kept[0],                        // first word alone
    words(name).join(""),           // the raw spelling: matchgroupinc
  ];
  return [...new Set(out)].filter((s) => s.length >= 2 && s.length <= 40);
}

/** Find a company's public board by name, without the user hunting for a token.
 *  Probes each candidate slug against both providers and returns the first
 *  board that exists AND has jobs on it — an empty board is usually a wrong
 *  slug that happens to resolve. */
export async function discoverBoard(name: string): Promise<BoardHit | null> {
  const candidates = slugCandidates(name);
  if (!candidates.length) return null;

  // Probe in parallel, but keep candidate order when picking a winner so the
  // closest spelling wins over a loose one.
  const probes = candidates.flatMap((slug) =>
    (["greenhouse", "lever", "ashby"] as const).map(async (ats) => ({
      ats, slug, jobCount: await checkBoard(ats, slug),
    })),
  );
  const results = await Promise.all(probes);

  // Keep candidate order so the closest spelling wins, but where one spelling
  // exists on more than one provider, take the board carrying more jobs — a
  // company that moved ATS often leaves a near-empty board behind on the old one.
  for (const slug of candidates) {
    const live = results
      .filter((r) => r.slug === slug && r.jobCount !== null && r.jobCount > 0)
      .sort((a, b) => (b.jobCount ?? 0) - (a.jobCount ?? 0));
    if (live.length) {
      const best = live[0];
      return { ats: best.ats, slug: best.slug, jobCount: best.jobCount as number };
    }
  }
  return null;
}

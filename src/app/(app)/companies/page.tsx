import { db, SELF } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkBoard, discoverBoard } from "@/lib/boards";
import { Icon, Empty } from "@/app/_ui";
import { Flash } from "@/app/_toast";
import { SubmitButton } from "@/app/_submit";

export const dynamic = "force-dynamic";

const ATS = [
  { v: "greenhouse", l: "Greenhouse" },
  { v: "lever", l: "Lever" },
  { v: "ashby", l: "Ashby" },
];

async function addCompany(formData: FormData) {
  "use server";
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;

  // Give the token if you know it; otherwise the board is found from the name.
  const typedSlug = String(formData.get("slug") ?? "").trim().toLowerCase();
  let ats = String(formData.get("ats") ?? "greenhouse");
  let slug = typedSlug;
  let jobCount: number | null = null;

  if (slug) {
    jobCount = await checkBoard(ats, slug);
  } else {
    const hit = await discoverBoard(name);
    if (!hit) {
      revalidatePath("/companies");
      redirect(`/companies?saved=company-not-found&name=${encodeURIComponent(name)}`);
    }
    ats = hit.ats;
    slug = hit.slug;
    jobCount = hit.jobCount;
  }

  await db.company.upsert({
    where: { userId_ats_slug: { userId: SELF, ats, slug } },
    update: { name, jobCount, checkedAt: new Date() },
    create: { userId: SELF, name, ats, slug, jobCount, checkedAt: new Date() },
  });
  revalidatePath("/companies");
  redirect(`/companies?saved=${typedSlug ? "company-added" : "company-found"}`);
}

async function recheckCompany(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const c = await db.company.findUnique({ where: { id } });
  if (!c) return;
  const jobCount = await checkBoard(c.ats, c.slug);
  await db.company.update({ where: { id }, data: { jobCount, checkedAt: new Date() } });
  revalidatePath("/companies");
  redirect("/companies?saved=company-checked");
}

async function deleteCompany(formData: FormData) {
  "use server";
  await db.company.delete({ where: { id: String(formData.get("id")) } });
  revalidatePath("/companies");
  redirect("/companies?saved=company-removed");
}

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const saved = (await searchParams).saved;
  const companies = await db.company.findMany({ orderBy: { createdAt: "desc" } });
  const atsLabel = (v: string) => ATS.find((a) => a.v === v)?.l ?? v;
  const boardUrl = (ats: string, slug: string) =>
    ats === "greenhouse" ? `https://boards.greenhouse.io/${slug}`
      : ats === "ashby" ? `https://jobs.ashbyhq.com/${slug}`
      : `https://jobs.lever.co/${slug}`;

  return (
    <>
      <header className="topbar">
        <div><div className="crumb">Setup</div><h1>Companies</h1></div>
        <span className="pill pill-source">{companies.length} career pages</span>
      </header>

      <div className="content">
        <Flash code={saved} />
        <p className="page-sub">
          Most companies list jobs on their own website, and plenty of those never show up on LinkedIn or
          Indeed. Add a company here and JobLoop will check its careers page every time it searches for you.
          Type the name and it finds the page itself — no links to copy.
        </p>

        {/* Add */}
        <form action={addCompany} className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 14, alignItems: "end" }}>
            <div className="field">
              <label>Which company do you want to watch?</label>
              <input name="name" placeholder="Figma" required className="input" />
            </div>
            <div><SubmitButton className="btn" pendingLabel="Finding board…"><Icon.bolt size={16} />Find &amp; add</SubmitButton></div>
          </div>
          <details className="cover" style={{ marginTop: 0 }}>
            <summary>Couldn&apos;t find it? Add it by hand</summary>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: 14, alignItems: "end", marginTop: 10 }}>
              <div className="field">
                <label>Careers page provider</label>
                <select name="ats" defaultValue="greenhouse" className="select">{ATS.map((a) => <option key={a.v} value={a.v}>{a.l}</option>)}</select>
              </div>
              <div className="field">
                <label>
                  Their careers page name
                  <span className="hint"> — the last bit of the web address, e.g. boards.greenhouse.io/<b>figma</b></span>
                </label>
                <input name="slug" placeholder="figma" className="input" />
              </div>
            </div>
          </details>
        </form>

        {/* List */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 20 }}>
          {companies.map((c) => (
            <div key={c.id} className="card card-pad hoverable row-between" style={{ flexWrap: "wrap", gap: 10 }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="loop-title" style={{ fontSize: 15 }}>{c.name}</span>
                  <span className="pill pill-interview">{atsLabel(c.ats)}</span>
                  {!c.checkedAt
                    ? <span className="pill pill-pending"><span className="dot" />not checked yet</span>
                    : (c.jobCount ?? 0) > 0
                      ? <span className="pill pill-applied"><span className="dot" />{c.jobCount} jobs open now</span>
                      : <span className="pill pill-rejected"><span className="dot" />couldn't reach their page</span>}
                </div>
                <a href={boardUrl(c.ats, c.slug)} target="_blank" rel="noreferrer" className="hint" style={{ marginTop: 4, display: "inline-block", color: "var(--brand-ink)" }}>
                  {c.ats === "greenhouse" ? "boards.greenhouse.io/" : c.ats === "ashby" ? "jobs.ashbyhq.com/" : "jobs.lever.co/"}{c.slug} ↗
                </a>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <form action={recheckCompany}>
                  <input type="hidden" name="id" value={c.id} />
                  <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Checking…">Refresh</SubmitButton>
                </form>
                <form action={deleteCompany}>
                  <input type="hidden" name="id" value={c.id} />
                  <button type="submit" className="btn btn-sm btn-ghost" style={{ color: "var(--rose)" }}>Remove</button>
                </form>
              </div>
            </div>
          ))}
        </div>

        {companies.length === 0 && (
          <div style={{ marginTop: 20 }}>
            <Empty title="No target companies yet">Add a Greenhouse or Lever board token above to pull from a company&apos;s own career page.</Empty>
          </div>
        )}
      </div>
    </>
  );
}

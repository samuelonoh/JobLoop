import { db, SELF } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { queueLoop, queueDueLoops, nextRunAt } from "@/lib/runner";
import { availablePaidSources } from "@/lib/sources";
import { Icon, Empty } from "@/app/_ui";
import { Flash } from "@/app/_toast";
import { SubmitButton } from "@/app/_submit";
import { SourceRun } from "./_sourcerun";
import { SCHEDULES, EMPLOYMENT, WORKPLACE, POSTED, APPLICANTS, SENIORITY } from "./_options";

export const dynamic = "force-dynamic";

/** Every field a loop's search is made of, read from a submitted form. */
function readLoop(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim() || "Untitled";
  return {
    title,
    // The title is the search: "Frontend Developer" looks for frontend work.
    keywords: title,
    location: String(formData.get("location") ?? "").trim(),
    // Kept in step with `workplace` so older code paths still read correctly.
    remoteOnly: String(formData.get("workplace") ?? "") === "remote",
    schedule: String(formData.get("schedule") ?? "manual"),
    excludeWords: String(formData.get("excludeWords") ?? "").trim(),
    employmentType: String(formData.get("employmentType") ?? ""),
    seniority: String(formData.get("seniority") ?? ""),
    minSalary: Math.max(0, Number(formData.get("minSalary") ?? 0) || 0),
    workplace: String(formData.get("workplace") ?? ""),
    minScore: 0,   // kept for old rows; the fit score no longer gates anything
  };
}

async function createLoop(formData: FormData) {
  "use server";
  await db.loop.create({ data: { ...readLoop(formData), userId: SELF } });
  revalidatePath("/loops");
  redirect("/loops?saved=loop-created");
}

async function updateLoop(formData: FormData) {
  "use server";
  await db.loop.update({ where: { id: String(formData.get("id")) }, data: readLoop(formData) });
  revalidatePath("/loops");
  redirect("/loops?saved=loop-updated");
}

async function toggleLoop(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const loop = await db.loop.findUnique({ where: { id } });
  if (!loop) return;
  await db.loop.update({ where: { id }, data: { active: !loop.active } });
  revalidatePath("/loops");
  redirect(`/loops?saved=${loop.active ? "loop-paused" : "loop-resumed"}`);
}

async function deleteLoop(formData: FormData) {
  "use server";
  await db.loop.delete({ where: { id: String(formData.get("id")) } });
  revalidatePath("/loops");
  revalidatePath("/matches");
  redirect("/loops?saved=loop-deleted");
}

/** Run one paid board with the filters chosen in its dialog.
 *
 *  The filters are written back to the loop first, so the next dialog opens
 *  where this one was left and the loop's own searches agree with it. */
async function runSource(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const source = String(formData.get("source"));

  // Only the fields this board offered come back; the rest are left alone.
  const given: Record<string, string | number | boolean> = {};
  const loc = formData.get("location");
  if (loc !== null) { given.location = String(loc).trim(); }
  const wp = formData.get("workplace");
  if (wp !== null) {
    given.workplace = String(wp);
    given.remoteOnly = String(wp) === "remote";   // kept in step for older code
  }
  const pw = formData.get("postedWithin");
  if (pw !== null) given.postedWithin = Number(pw) || 0;
  const ma = formData.get("maxApplicants");
  if (ma !== null) given.maxApplicants = Number(ma) || 0;
  const et = formData.get("employmentType");
  if (et !== null) given.employmentType = String(et);

  if (Object.keys(given).length) await db.loop.update({ where: { id }, data: given });
  await queueLoop(id, true);
  revalidatePath("/loops");
  redirect(`/loops?saved=loop-queued-paid`);
}

async function runOne(formData: FormData) {
  "use server";
  // Paid sources are opt-in per run. A schedule never spends money; this only
  // does when the button that says so was the one pressed.
  const withPaid = formData.get("paid") === "1";
  // Queued rather than run here: scoring is one AI call per job found, and a
  // big search takes minutes. A web request does not get minutes.
  await queueLoop(String(formData.get("id")), withPaid);
  revalidatePath("/loops");
  redirect(`/loops?saved=${withPaid ? "loop-queued-paid" : "loop-queued"}`);
}

async function runDue() {
  "use server";
  const n = await queueDueLoops();
  revalidatePath("/loops");
  redirect(`/loops?saved=${n ? "loops-queued" : "loops-none-due"}`);
}

function fmtNext(d: Date | null, active: boolean): string {
  if (!active) return "Paused";
  if (!d) return "On demand";
  const mins = Math.round((d.getTime() - Date.now()) / 60000);
  if (mins <= 0) return "Due now";
  if (mins < 60) return `in ${mins}m`;
  const h = Math.round(mins / 60);
  return h < 24 ? `in ${h}h` : `in ${Math.round(h / 24)}d`;
}

export default async function LoopsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const saved = (await searchParams).saved;
  const loops = await db.loop.findMany({
    orderBy: [{ active: "desc" }, { createdAt: "desc" }],
    include: { _count: { select: { matches: true } } },
  });

  // Paid sources are only offered once configured — an unusable button is
  // worse than no button.
  // Each configured paid board gets its own button and its own filter dialog.
  const paid = availablePaidSources();

  const activeCount = loops.filter((l) => l.active).length;
  const totalMatches = loops.reduce((n, l) => n + l._count.matches, 0);
  const dueNow = loops.filter((l) => l.active && (nextRunAt(l)?.getTime() ?? Infinity) <= Date.now()).length;

  /** The advanced half of the form, shared by create and edit. */
  const Advanced = ({ l }: { l?: (typeof loops)[number] }) => (
    <details className="adv" open={Boolean(l && (l.excludeWords || l.employmentType || l.seniority || l.minSalary))}>
      <summary><Icon.bolt size={13} />Advanced filters</summary>
      <div className="adv-grid">
        <label className="fld">
          <span>Job type</span>
          <select name="employmentType" defaultValue={l?.employmentType ?? ""} className="select">
            {EMPLOYMENT.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
          </select>
        </label>
        <label className="fld">
          <span>Level</span>
          <select name="seniority" defaultValue={l?.seniority ?? ""} className="select">
            {SENIORITY.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
          </select>
        </label>
        <label className="fld">
          <span>Minimum salary <i>when stated</i></span>
          <input name="minSalary" type="number" min={0} step={1000} defaultValue={l?.minSalary || ""} placeholder="80000" className="input" />
        </label>
        <label className="fld adv-wide">
          <span>Exclude titles containing <i>comma separated</i></span>
          <input name="excludeWords" defaultValue={l?.excludeWords ?? ""} placeholder="crypto, unpaid, commission only" className="input" />
        </label>
      </div>
    </details>
  );

  return (
    <>
      <header className="topbar">
        <div><div className="crumb">Workspace</div><h1>Loops</h1></div>
        <div className="topbar-actions">
          <span className="stat-inline"><b>{activeCount}</b> active</span>
          <span className="stat-inline"><b>{totalMatches}</b> jobs found</span>
          <form action={runDue}>
            <SubmitButton className={dueNow ? "btn btn-sm" : "btn btn-sm btn-ghost"} pendingLabel="Running…">
              <Icon.play size={14} />{dueNow ? `Run ${dueNow} due` : "Run due"}
            </SubmitButton>
          </form>
        </div>
      </header>

      <div className="content">
        <Flash code={saved} />

        {/* Create */}
        <form action={createLoop} className="card card-pad loop-form">
          <div className="loop-form-main">
            <label className="fld fld-grow">
              <span>What job are you looking for?</span>
              <input name="title" placeholder="Frontend Developer" required className="input input-lg" />
            </label>
            <label className="fld">
              <span>Where</span>
              <input name="location" placeholder="Anywhere" className="input" />
            </label>
            <label className="fld">
              <span>How often</span>
              <select name="schedule" defaultValue="daily" className="select">
                {SCHEDULES.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
              </select>
            </label>
            <label className="fld">
              <span>Workplace</span>
              <select name="workplace" defaultValue="remote" className="select">
                {WORKPLACE.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
              </select>
            </label>
            <SubmitButton className="btn" pendingLabel="Creating…"><Icon.bolt size={15} />Create loop</SubmitButton>
          </div>
          <Advanced />
        </form>

        {/* Loops */}
        <div className="loop-grid">
          {loops.map((l) => {
            const next = nextRunAt(l);
            const due = l.active && (next?.getTime() ?? Infinity) <= Date.now();
            const place = l.workplace || (l.remoteOnly ? "remote" : "");
            const chips = [
              l.location || "Anywhere",
              WORKPLACE.find((w) => w.v === place && w.v)?.l ?? "",
              POSTED.find((o) => o.v === String(l.postedWithin) && o.v !== "0")?.l ?? "",
              l.maxApplicants ? `Under ${l.maxApplicants} applicants` : "",
              EMPLOYMENT.find((e) => e.v === l.employmentType && e.v)?.l ?? "",
              SENIORITY.find((e) => e.v === l.seniority && e.v)?.l ?? "",
              l.minSalary ? `${l.minSalary.toLocaleString()}+` : "",
              l.excludeWords ? `excl. ${l.excludeWords}` : "",
            ].filter(Boolean);

            return (
              <article key={l.id} className={`card loop-card${l.active ? "" : " is-paused"}`}>
                <div className="loop-head">
                  <div className="loop-name">
                    <span className={`dot-state${l.active ? " on" : ""}`} title={l.active ? "Active" : "Paused"} />
                    <h3>{l.title}</h3>
                  </div>
                  <div className="loop-count"><b>{l._count.matches}</b><span>jobs</span></div>
                </div>

                <div className="loop-chips">
                  {chips.map((c) => <span key={c} className="loop-chip">{c}</span>)}
                </div>

                {l.lastError && (
                  <p className="loop-error" role="alert">
                    Last run failed: {l.lastError}
                  </p>
                )}

                <div className="loop-foot">
                  <span className={`loop-next${due ? " due" : ""}${l.queuedAt ? " queued" : ""}`}>
                    {l.queuedAt
                      ? "Queued — running shortly"
                      : `${SCHEDULES.find((s) => s.v === l.schedule)?.l} · ${fmtNext(next, l.active)}`}
                  </span>
                  <div className="loop-run">
                    <form action={runOne}>
                      <input type="hidden" name="id" value={l.id} />
                      <SubmitButton className="btn btn-sm" pendingLabel="Queueing…">
                        <Icon.play size={13} />{l.queuedAt ? "Queued" : "Run"}
                      </SubmitButton>
                    </form>
                    {paid.map((p) => (
                      <SourceRun key={p.name} source={p} action={runSource} loop={{
                        id: l.id,
                        title: l.title,
                        location: l.location,
                        workplace: l.workplace || (l.remoteOnly ? "remote" : ""),
                        postedWithin: l.postedWithin,
                        maxApplicants: l.maxApplicants,
                        employmentType: l.employmentType,
                      }} />
                    ))}
                  </div>
                </div>

                <div className="loop-manage">
                  <form action={toggleLoop}>
                    <input type="hidden" name="id" value={l.id} />
                    <SubmitButton className="link-btn" pendingLabel="…">{l.active ? "Pause" : "Resume"}</SubmitButton>
                  </form>
                  <details className="loop-edit">
                    <summary>Edit</summary>
                    <form key={`${l.id}:${l.title}:${l.schedule}`} action={updateLoop} className="card card-pad loop-form loop-form-edit">
                      <input type="hidden" name="id" value={l.id} />
                      <div className="loop-form-main">
                        <label className="fld fld-grow"><span>Job</span><input name="title" defaultValue={l.title} className="input" /></label>
                        <label className="fld"><span>Where</span><input name="location" defaultValue={l.location} placeholder="Anywhere" className="input" /></label>
                        <label className="fld"><span>How often</span>
                          <select name="schedule" defaultValue={l.schedule} className="select">
                            {SCHEDULES.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
                          </select>
                        </label>
                        <label className="fld"><span>Workplace</span>
                          <select name="workplace" defaultValue={l.workplace || (l.remoteOnly ? "remote" : "")} className="select">
                            {WORKPLACE.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                          </select>
                        </label>
                        <SubmitButton className="btn btn-sm" pendingLabel="Saving…">Save</SubmitButton>
                      </div>
                      <Advanced l={l} />
                    </form>
                  </details>
                  <details className="loop-edit danger">
                    <summary>Delete</summary>
                    <form action={deleteLoop} className="card card-pad loop-delete">
                      <input type="hidden" name="id" value={l.id} />
                      <p>Deletes this loop and its {l._count.matches} saved jobs. Cannot be undone.</p>
                      <SubmitButton className="btn btn-sm btn-danger" pendingLabel="Deleting…">Delete permanently</SubmitButton>
                    </form>
                  </details>
                </div>
              </article>
            );
          })}
        </div>

        {loops.length === 0 && (
          <Empty title="No loops yet">Name a job above and JobLoop will keep looking for it.</Empty>
        )}
      </div>
    </>
  );
}

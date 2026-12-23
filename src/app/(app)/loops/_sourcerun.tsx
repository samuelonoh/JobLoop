"use client";

import { useRef } from "react";
import { SubmitButton } from "@/app/_submit";
import { WORKPLACE, POSTED, APPLICANTS, EMPLOYMENT } from "./_options";

// One button per paid board, each opening its own dialog.
//
// The boards do not offer the same filters — only LinkedIn exposes an
// applicant count — so a shared "+ LinkedIn + Indeed" button could never ask
// the right questions. Each source declares what it honours and this dialog
// renders exactly that, then runs that one board with the answers.

export type SourceInfo = {
  name: string;
  label: string;
  /** Filters this board can actually act on. */
  filters: string[];
};

export type LoopValues = {
  id: string;
  title: string;
  location: string;
  workplace: string;
  postedWithin: number;
  maxApplicants: number;
  employmentType: string;
};

export function SourceRun({
  source,
  loop,
  action,
}: {
  source: SourceInfo;
  loop: LoopValues;
  action: (formData: FormData) => void | Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const has = (f: string) => source.filters.includes(f);
  const close = () => ref.current?.close();

  return (
    <>
      <button type="button" className="btn btn-sm btn-ghost btn-src" onClick={() => ref.current?.showModal()}>
        <span className="src-mark" aria-hidden>{source.label[0]}</span>
        Search {source.label}
      </button>

      <dialog
        ref={ref}
        className="modal"
        // Clicking the backdrop is the dialog element itself; clicking the
        // panel is a child, so only the former closes.
        onClick={(e) => { if (e.target === ref.current) close(); }}
      >
        <form action={action} className="modal-panel">
          <input type="hidden" name="id" value={loop.id} />
          <input type="hidden" name="source" value={source.name} />

          <header className="modal-head">
            <div>
              <div className="modal-eyebrow">{source.label}</div>
              <h3>{loop.title}</h3>
            </div>
            <button type="button" className="modal-x" onClick={close} aria-label="Close">×</button>
          </header>

          <div className="modal-grid">
            {has("location") && (
              <label className="fld modal-wide">
                <span>Where</span>
                <input name="location" defaultValue={loop.location} placeholder="Anywhere" className="input" />
              </label>
            )}
            {has("workplace") && (
              <label className="fld">
                <span>Workplace</span>
                <select name="workplace" defaultValue={loop.workplace} className="select">
                  {WORKPLACE.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </label>
            )}
            {has("posted") && (
              <label className="fld">
                <span>Date posted</span>
                <select name="postedWithin" defaultValue={String(loop.postedWithin)} className="select">
                  {POSTED.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </label>
            )}
            {has("applicants") && (
              <label className="fld">
                <span>Applicants</span>
                <select name="maxApplicants" defaultValue={String(loop.maxApplicants)} className="select">
                  {APPLICANTS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </label>
            )}
            {has("jobType") && (
              <label className="fld">
                <span>Job type</span>
                <select name="employmentType" defaultValue={loop.employmentType} className="select">
                  {EMPLOYMENT.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </label>
            )}
          </div>

          <footer className="modal-foot">
            <span className="modal-note">Searches {source.label} now. Choices are kept for next time.</span>
            <div className="modal-acts">
              <button type="button" className="btn btn-sm btn-ghost" onClick={close}>Cancel</button>
              <SubmitButton className="btn btn-sm" pendingLabel="Searching…">Search {source.label}</SubmitButton>
            </div>
          </footer>
        </form>
      </dialog>
    </>
  );
}

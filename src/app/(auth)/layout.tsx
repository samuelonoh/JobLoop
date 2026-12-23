import type { ReactNode } from "react";
import { Logo } from "../_ui";

// The signed-out half of the app.
//
// Two panels: the form on the left at a comfortable reading width, and on the
// right the thing the product actually does. The right panel is decoration
// and is the first thing to go on a narrow screen — a password field is not
// improved by a diagram next to it.

const STEPS = [
  { n: "01", t: "Loop", d: "Saved searches sweep a dozen job boards on their own schedule." },
  { n: "02", t: "Match", d: "Every job is scored against your CV. The score ranks — it never hides." },
  { n: "03", t: "Tailor", d: "Your CV and cover letter, rewritten for one job, with an ATS check." },
  { n: "04", t: "Reach", d: "Who to email at the company, the note, and the follow-up." },
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <main className="auth-panel">
        <div className="auth-card">
          <div className="auth-brand"><Logo /></div>
          {children}
        </div>
        <p className="auth-foot">
          Self-hosted. Your CV, applications and contacts stay in your own database.
        </p>
      </main>

      <aside className="auth-aside" aria-hidden="true">
        <div className="auth-aside-inner">
          <p className="auth-kicker">The loop</p>
          <h2 className="auth-head">
            Stop hunting.<br />
            <span className="auth-head-accent">Start shortlisting.</span>
          </h2>
          <ol className="auth-steps">
            {STEPS.map((s) => (
              <li key={s.n}>
                <span className="auth-step-n">{s.n}</span>
                <span className="auth-step-body">
                  <strong>{s.t}</strong>
                  <span>{s.d}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </aside>
    </div>
  );
}

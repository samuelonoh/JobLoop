import { db } from "@/lib/db";
import { askCoach, clearCoach } from "@/app/actions";
import { buildFindings } from "@/lib/coach";
import { Icon } from "@/app/_ui";
import { SubmitButton } from "@/app/_submit";
import { Rich } from "./_rich";

export const dynamic = "force-dynamic";

// Career coach.
//
// It was a chat box with four canned prompts, which puts the work on you to
// know what to ask. But the answer is already in your data: if you have sent
// twelve applications and had no reply, nothing you could type is more useful
// than being told that, with the number attached and a button to act on it.
//
// So the page leads with the diagnosis — computed, not guessed, so it is the
// same answer twice — and keeps the conversation underneath for the questions
// a checklist cannot answer.

const SEV: Record<string, { label: string; tone: string }> = {
  blocking: { label: "Stops everything", tone: "sev-blocking" },
  problem: { label: "Problem", tone: "sev-problem" },
  opportunity: { label: "Worth doing", tone: "sev-opportunity" },
  good: { label: "Going well", tone: "sev-good" },
};

const PRESETS = [
  "What should I do this week?",
  "Why am I not getting replies?",
  "Is my CV the problem, or my targeting?",
  "Which loops should I change?",
];

export default async function CoachPage() {
  const [messages, { findings, headline }] = await Promise.all([
    db.coachMessage.findMany({ orderBy: { createdAt: "asc" } }),
    buildFindings(),
  ]);

  const problems = findings.filter((f) => f.severity === "blocking" || f.severity === "problem");
  const rest = findings.filter((f) => f.severity !== "blocking" && f.severity !== "problem");

  return (
    <>
      <header className="topbar">
        <div><div className="crumb">Workspace</div><h1>Career coach</h1></div>
        {messages.length > 0 && (
          <form action={clearCoach}>
            <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Clearing…">Clear conversation</SubmitButton>
          </form>
        )}
      </header>

      <div className="content">
        {/* The diagnosis. Read off your own data, no model involved. */}
        <section className="next">
          <div className="next-text">
            <div className="next-eyebrow">Where you stand</div>
            <h2>{headline}</h2>
            <p>
              {problems.length
                ? `${problems.length} thing${problems.length === 1 ? "" : "s"} ${problems.length === 1 ? "is" : "are"} holding the search back, ${rest.length ? `and ${rest.length} more would help.` : "listed below."}`
                : findings.length
                  ? "Nothing is blocking you. These are the things that would move the needle next."
                  : "Not enough has happened yet to say anything useful. Run a loop and come back."}
            </p>
          </div>
        </section>

        {findings.length > 0 && (
          <section className="sect">
            <div className="sect-head">
              <h2>What the data says</h2>
              <span className="hint">Worked out from your own numbers — no AI, same answer every time</span>
            </div>
            <ul className="findings">
              {findings.map((f) => {
                const sev = SEV[f.severity] ?? SEV.opportunity;
                return (
                  <li key={f.id} className={`finding ${sev.tone}`}>
                    <div className="finding-main">
                      <span className="finding-sev">{sev.label}</span>
                      <h3>{f.title}</h3>
                      <p className="finding-detail">{f.detail}</p>
                      <p className="finding-fix">{f.fix}</p>
                    </div>
                    <a href={f.href} className="btn btn-sm">{f.cta}<Icon.arrow size={14} /></a>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* The conversation, for what a checklist cannot answer. */}
        <section className="sect">
          <div className="sect-head">
            <h2>Ask about any of it</h2>
            <span className="hint">The coach sees everything above</span>
          </div>

          {messages.length > 0 && (
            <div className="thread">
              {messages.map((m) => (
                <div key={m.id} className={`turn turn-${m.role}`}>
                  {m.role === "assistant" && (
                    <span className="turn-who"><Icon.compass size={14} />Coach</span>
                  )}
                  <div className="turn-body">
                    {m.role === "assistant" ? <Rich text={m.content} /> : m.content}
                  </div>
                </div>
              ))}
            </div>
          )}

          <form action={askCoach} className="ask">
            <input
              name="question" required className="input input-lg"
              placeholder="e.g. Should I widen my loops or fix my CV first?"
              aria-label="Ask the coach"
            />
            <SubmitButton className="btn" pendingLabel="Thinking…"><Icon.compass size={16} />Ask</SubmitButton>
          </form>

          <div className="ask-presets">
            {PRESETS.map((p) => (
              <form key={p} action={askCoach}>
                <input type="hidden" name="question" value={p} />
                <SubmitButton className="preset" pendingLabel="Thinking…">{p}</SubmitButton>
              </form>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

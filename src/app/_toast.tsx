// Action confirmations. Server actions redirect to `?saved=<code>` and the
// page renders this — a floating toast, visible wherever you're scrolled.

const MESSAGES: Record<string, string> = {
  "loop-run-paid": "Searched everything, LinkedIn included. New jobs are in Matches.",
  "company-found": "Found their careers page and added it. Their jobs will show up in your searches from now on.",
  "company-not-found": "Couldn\u2019t find a careers page for that name. They may not use one JobLoop can read — try adding it by hand below.",
  "cover-drafted": "Cover letter redrafted for this job.",
  "cover-template": "Cover letter template saved — generated letters will follow its shape.",
  "cover-template-removed": "Cover letter template removed.",
  "skills-cleaned": "Skills list cleaned — capability words moved out, your own skills kept.",
  "skills-already-clean": "Skills list already reads as tools only. Nothing to change.",
  "ai-failed": "The AI call failed — see the reason below. Nothing was changed.",
  "tailor-rejected": "Rewrite refused — it would have damaged your résumé. Your text is untouched.",
  // profile
  profile: "Profile saved.",
  resume: "Résumé added to your library.",
  default: "Default résumé switched — tailoring now starts from it.",
  removed: "Résumé removed.",
  template: "Template saved — tailored résumés will use this layout.",
  "template-removed": "Template removed.",
  answer: "Answer added to your screening answers.",
  refilled: "Details and screening answers re-read from your résumé.",
  cover: "Cover-letter sample saved.",
  // loops
  "loop-created": "Loop created.",
  "loop-updated": "Loop updated.",
  "loop-queued": "Queued. The worker picks it up within a few minutes and new jobs appear in Matches.",
  "loop-queued-paid": "Queued, LinkedIn and Indeed included. New jobs appear in Matches when it finishes.",
  "loops-queued": "Every due loop is queued. New jobs appear in Matches as each finishes.",
  "loops-none-due": "Nothing is due yet. Run a single loop if you want it now.",
  "loop-run": "Loop finished running — check Matches.",
  "loops-run": "All due loops finished — check Matches.",
  "loop-paused": "Loop paused.",
  "loop-resumed": "Loop resumed.",
  "loop-deleted": "Loop deleted.",
  // applications
  logged: "Application logged. It\u2019s tracked from here \u2014 stage, follow-ups and notes.",
  deleted: "Application removed. The job is back on Matches.",
  // outreach
  "outreach-created": "Addresses found and the note drafted. Check who it is going to before you send.",
  "outreach-refound": "Looked again with that domain.",
  "outreach-recipient": "Address set.",
  "outreach-saved": "Email saved.",
  "outreach-status": "Status updated.",
  "outreach-sent": "Sent. A follow-up reminder is set for a week out.",
  "outreach-marked": "Marked as sent. A follow-up reminder is set for a week out.",
  "outreach-followup": "Follow-up updated.",
  "outreach-attachment": "CV choice saved. The email\u2019s closing line matches it.",
  "outreach-verified": "Address checked. The result is next to it.",
  "outreach-followed": "Follow-up recorded. Two messages is enough.",
  "outreach-deleted": "Outreach removed.",
  // tailor
  tailored: "Résumé and cover letter tailored.",
  checked: "ATS check complete.",
  regenerated: "Regenerated with the ATS feedback applied.",
  "tailor-saved": "Saved as a CV variant.",
  "tailor-deleted": "Tailoring deleted.",
  // cv variants
  "cv-added": "CV variant added.",
  "cv-updated": "CV variant saved.",
  "cv-deleted": "CV variant deleted.",
  "cv-checked": "AI review complete.",
  "cv-built": "New variant built with AI.",
  // companies
  "company-added": "Company added and their careers page checked.",
  "company-checked": "Checked their careers page again.",
  "company-removed": "Company removed — JobLoop will stop checking them.",
};

export function Flash({ code, error, warn }: { code?: string; error?: string; warn?: string }) {
  // An action that refuses has to say so. Silently redirecting back to an
  // unchanged page is indistinguishable from the feature being broken.
  if (error) {
    return (
      <div className="toast toast-bad" role="alert">
        <span className="tick">!</span>{error}
      </div>
    );
  }
  // The action went through, but something about the result needs saying
  // before it is acted on — a draft addressed to the wrong company's domain
  // is worse than one that failed to draft at all.
  if (warn) {
    return (
      <div className="toast toast-bad" role="alert">
        <span className="tick">!</span>{warn}
      </div>
    );
  }
  const message = MESSAGES[code ?? ""];
  if (!message) return null;
  return (
    <div className="toast" role="status" aria-live="polite">
      <span className="tick">✓</span>{message}
    </div>
  );
}

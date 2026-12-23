"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="content">
      <div className="card card-pad" style={{ maxWidth: 560, margin: "48px auto", textAlign: "center" }}>
        <h2 style={{ fontSize: 20 }}>Something went wrong</h2>
        <p className="hint" style={{ marginTop: 8 }}>
          An action didn&apos;t complete. If it was an AI feature (scoring, cover, CV check, coach), check your
          LLM API key and account credit in <code>.env</code>. If it was sending email, check your <code>SMTP_*</code> settings.
        </p>
        <p className="mono" style={{ fontSize: 12, color: "var(--faint)", marginTop: 12, wordBreak: "break-word" }}>
          {error.message || "Unknown error"}
        </p>
        <div style={{ marginTop: 16 }}>
          <button className="btn" onClick={reset}>Try again</button>
        </div>
      </div>
    </div>
  );
}

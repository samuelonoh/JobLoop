"use client";

import { useState } from "react";
import { Icon } from "@/app/_ui";

// Sending happens in your own mail client, so this is the handover.
//
// `mailto:` was the only route offered at first and it silently does nothing
// when the browser has no registered mail handler — which is the normal state
// of a browser on Windows that has never had Outlook set up. A dead button
// with no error is the worst possible failure, so the web compose links come
// first: they are plain URLs and work in any browser, signed in or not.

export function CopyButton({ text, label = "Copy", done = "Copied" }: { text: string; label?: string; done?: string }) {
  const [state, setState] = useState<"idle" | "ok" | "fail">("idle");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("ok");
    } catch {
      // Clipboard access is refused outside a secure context, which a
      // self-hosted app on plain http hits. Say so rather than look broken.
      setState("fail");
    }
    setTimeout(() => setState("idle"), 2200);
  };

  return (
    <button type="button" className="btn btn-sm btn-ghost" onClick={copy}>
      {state === "ok" ? <><Icon.check size={14} />{done}</>
        : state === "fail" ? <>Select and copy manually</>
        : <><Icon.doc size={14} />{label}</>}
    </button>
  );
}

/** Everywhere this email can be opened, ready to send. */
export function SendRow({
  to, subject, body, note,
}: { to: string; subject: string; body: string; note?: string }) {
  const [mailtoTried, setMailtoTried] = useState(false);
  const q = (s: string) => encodeURIComponent(s);

  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${q(to)}&su=${q(subject)}&body=${q(body)}`;
  const outlook = `https://outlook.live.com/mail/0/deeplink/compose?to=${q(to)}&subject=${q(subject)}&body=${q(body)}`;
  const mailto = `mailto:${q(to)}?subject=${q(subject)}&body=${q(body)}`;

  if (!to) {
    return <p className="send-none">Choose an address above and the send buttons appear here.</p>;
  }

  return (
    <div className="send">
      <div className="send-row">
        <a className="btn btn-sm" href={gmail} target="_blank" rel="noreferrer">
          <Icon.mail size={14} />Open in Gmail
        </a>
        <a className="btn btn-sm btn-ghost" href={outlook} target="_blank" rel="noreferrer">Outlook</a>
        <a className="btn btn-sm btn-ghost" href={mailto} onClick={() => setMailtoTried(true)}>Mail app</a>
        <CopyButton text={body} label="Copy body" done="Body copied" />
        <CopyButton text={to} label="Copy address" done="Address copied" />
      </div>
      {mailtoTried && (
        <p className="send-hint">
          If nothing opened, this computer has no mail app set up — use Gmail or Outlook above.
        </p>
      )}
      {note && <p className="send-hint">{note}</p>}
    </div>
  );
}

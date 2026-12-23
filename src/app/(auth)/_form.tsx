"use client";

import { useId, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

// Shared pieces of the sign-in forms.

export function AuthNotice({ tone, children }: { tone: "good" | "bad" | "plain"; children: ReactNode }) {
  return (
    <div className={`auth-notice auth-notice-${tone}`} role={tone === "bad" ? "alert" : "status"}>
      {children}
    </div>
  );
}

/** A password input with a reveal toggle.
 *
 *  Typing a long password blind is how people end up choosing short ones, so
 *  the toggle is here on every password field rather than only on sign-up. */
export function PasswordField({
  name,
  label,
  autoComplete,
  hint,
  aside,
}: {
  name: string;
  label: string;
  autoComplete: string;
  hint?: string;
  aside?: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  const id = useId();

  return (
    <label className="fld" htmlFor={id}>
      <span className="fld-row">
        {label}
        {aside}
      </span>
      <span className="pw">
        <input
          id={id}
          name={name}
          type={shown ? "text" : "password"}
          autoComplete={autoComplete}
          required
          minLength={10}
          className="input"
          placeholder="••••••••••"
        />
        <button
          type="button"
          className="pw-toggle"
          onClick={() => setShown((v) => !v)}
          aria-label={shown ? "Hide password" : "Show password"}
          aria-pressed={shown}
        >
          {shown ? "Hide" : "Show"}
        </button>
      </span>
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** A submit button that says what it is doing.
 *
 *  Sign-up hashes a password with scrypt, which deliberately takes a moment.
 *  Without this the page looks like it ignored the click, and people click
 *  again. */
export function SubmitButton({ idle, busy }: { idle: string; busy: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-primary btn-lg auth-submit" disabled={pending}>
      {pending ? busy : idle}
    </button>
  );
}

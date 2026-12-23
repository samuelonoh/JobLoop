"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

// Submit button that shows a spinner + pending label while its form's server
// action runs. Must be rendered inside the <form> it submits.
export function SubmitButton({
  children,
  pendingLabel,
  className = "btn",
  disabled,
  title,
  formAction,
}: {
  children: ReactNode;
  pendingLabel?: string;
  className?: string;
  disabled?: boolean;
  title?: string;
  formAction?: (formData: FormData) => void | Promise<void>;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending || disabled} aria-busy={pending} title={title} formAction={formAction}>
      {pending ? (
        <>
          <span className="spinner" aria-hidden /> {pendingLabel ?? "Working…"}
        </>
      ) : (
        children
      )}
    </button>
  );
}

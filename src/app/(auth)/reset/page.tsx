import Link from "next/link";
import { resetAction } from "@/app/auth-actions";
import { checkResetToken } from "@/lib/auth";
import { AuthNotice, SubmitButton, PasswordField } from "../_form";

export const metadata = { title: "Choose a new password — JobLoop" };

export default async function ResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const token = sp.token ?? "";

  // Check the token before drawing the form. Letting someone type a new
  // password into a form backed by a dead link, then telling them after, is a
  // small cruelty that is easy to avoid.
  const check = await checkResetToken(token);

  if (!check.ok) {
    return (
      <>
        <header className="auth-title">
          <h1>That link no longer works</h1>
          <p>{check.fault}</p>
        </header>
        <p className="auth-alt">
          <Link href="/forgot">Ask for a new link</Link>
        </p>
      </>
    );
  }

  return (
    <>
      <header className="auth-title">
        <h1>Choose a new password</h1>
        <p>Once this is saved, every other signed-in browser is signed out.</p>
      </header>

      {sp.error && <AuthNotice tone="bad">{sp.error}</AuthNotice>}

      <form action={resetAction} className="auth-form">
        <input type="hidden" name="token" value={token} />

        <PasswordField
          name="password"
          label="New password"
          autoComplete="new-password"
          hint="At least 10 characters."
        />
        <PasswordField name="confirm" label="Confirm new password" autoComplete="new-password" />

        <SubmitButton idle="Save and sign in" busy="Saving…" />
      </form>
    </>
  );
}

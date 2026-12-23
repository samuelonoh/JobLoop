import Link from "next/link";
import { forgotAction } from "@/app/auth-actions";
import { AuthNotice, SubmitButton } from "../_form";

export const metadata = { title: "Reset your password — JobLoop" };

export default async function ForgotPage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string; nomail?: string; error?: string }>;
}) {
  const sp = await searchParams;

  // The confirmation is deliberately the same whether or not that address has
  // an account. Anything else turns this form into a way of finding out who
  // is registered here.
  if (sp.sent) {
    return (
      <>
        <header className="auth-title">
          <h1>Check your email</h1>
          <p>
            If there is an account for that address, a link to choose a new password is on its way.
            It works once, and stops working after an hour.
          </p>
        </header>

        {sp.nomail && (
          <div className="auth-link-out">
            <p className="auth-link-why">
              This install has no mail server configured, so nothing was actually sent. The link was
              written to the server log instead &mdash; ask whoever runs this install for it, or for a
              new password.
            </p>
          </div>
        )}

        <p className="auth-alt">
          <Link href="/login">Back to sign in</Link>
        </p>
      </>
    );
  }

  return (
    <>
      <header className="auth-title">
        <h1>Forgot your password</h1>
        <p>Give the address you signed up with and we will send a link to set a new one.</p>
      </header>

      {sp.error && <AuthNotice tone="bad">{sp.error}</AuthNotice>}

      <form action={forgotAction} className="auth-form">
        <label className="fld">
          <span>Email</span>
          <input
            name="email"
            type="email"
            autoComplete="username"
            autoFocus
            required
            placeholder="you@company.com"
            className="input"
          />
        </label>

        <SubmitButton idle="Send the link" busy="Sending…" />
      </form>

      <p className="auth-alt">
        Remembered it? <Link href="/login">Sign in</Link>
      </p>
    </>
  );
}

import Link from "next/link";
import { logInAction } from "@/app/auth-actions";
import { AuthNotice, SubmitButton, PasswordField } from "../_form";

export const metadata = { title: "Sign in — JobLoop" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; email?: string; next?: string; reset?: string; signedout?: string }>;
}) {
  const sp = await searchParams;

  return (
    <>
      <header className="auth-title">
        <h1>Welcome back</h1>
        <p>Sign in to pick up where your search left off.</p>
      </header>

      {sp.reset && <AuthNotice tone="good">Password changed. Sign in with the new one.</AuthNotice>}
      {sp.signedout && <AuthNotice tone="plain">You are signed out.</AuthNotice>}
      {sp.error && <AuthNotice tone="bad">{sp.error}</AuthNotice>}

      <form action={logInAction} className="auth-form">
        {sp.next && <input type="hidden" name="next" value={sp.next} />}

        <label className="fld">
          <span>Email</span>
          <input
            name="email"
            type="email"
            defaultValue={sp.email ?? ""}
            autoComplete="username"
            autoFocus
            required
            placeholder="you@company.com"
            className="input"
          />
        </label>

        <PasswordField
          name="password"
          label="Password"
          autoComplete="current-password"
          aside={<Link href="/forgot" className="auth-inline-link">Forgot it?</Link>}
        />

        <SubmitButton idle="Sign in" busy="Signing in…" />
      </form>

      <p className="auth-alt">
        No account yet? <Link href="/signup">Create one</Link>
      </p>
    </>
  );
}

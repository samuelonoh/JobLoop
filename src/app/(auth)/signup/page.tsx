import Link from "next/link";
import { signUpAction } from "@/app/auth-actions";
import { signupIsOpen } from "@/lib/auth";
import { AuthNotice, SubmitButton, PasswordField } from "../_form";

export const metadata = { title: "Create an account — JobLoop" };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; email?: string; name?: string; next?: string }>;
}) {
  const sp = await searchParams;
  const open = signupIsOpen();

  return (
    <>
      <header className="auth-title">
        <h1>Create your account</h1>
        <p>
          Your own CV, loops and applications. Nobody else on this install can see them.
          {!open && " Creating one needs an invite code."}
        </p>
      </header>

      {sp.error && <AuthNotice tone="bad">{sp.error}</AuthNotice>}

      <form action={signUpAction} className="auth-form">
        {sp.next && <input type="hidden" name="next" value={sp.next} />}

        {!open && (
          <label className="fld">
            <span>Invite code</span>
            <input
              name="invite"
              autoFocus
              required
              autoComplete="off"
              placeholder="From whoever runs this install"
              className="input"
            />
            <span className="hint">
              This install&rsquo;s AI keys are paid for by its owner, so accounts are by invitation.
            </span>
          </label>
        )}

        <label className="fld">
          <span>Your name</span>
          <input
            name="name"
            defaultValue={sp.name ?? ""}
            autoComplete="name"
            placeholder="Ada Lovelace"
            className="input"
          />
          <span className="hint">Used on tailored CVs and cover letters. You can change it later.</span>
        </label>

        <label className="fld">
          <span>Email</span>
          <input
            name="email"
            type="email"
            defaultValue={sp.email ?? ""}
            autoComplete="username"
            required
            placeholder="you@company.com"
            className="input"
          />
        </label>

        <PasswordField
          name="password"
          label="Password"
          autoComplete="new-password"
          hint="At least 10 characters. Length beats punctuation — a short phrase you will remember is stronger than P@ssw0rd."
        />

        <PasswordField name="confirm" label="Confirm password" autoComplete="new-password" />

        <SubmitButton idle="Create account" busy="Creating…" />
      </form>

      <p className="auth-alt">
        Already have one? <Link href="/login">Sign in</Link>
      </p>
    </>
  );
}

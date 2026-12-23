import { logOutAction } from "./auth-actions";

// Who is signed in, and the way out.
//
// Sign-out is a form rather than a link because it changes state: a GET that
// ends your session can be fired by any image tag on any page you visit.

function initials(name: string, email: string): string {
  const source = name.trim() || email;
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const second = parts.length > 1 ? parts[1][0] : "";
  return (first + second).toUpperCase();
}

export function AccountMenu({ name, email }: { name: string; email: string }) {
  return (
    <div className="acct">
      <div className="acct-who">
        <span className="acct-mark" aria-hidden="true">{initials(name, email)}</span>
        <span className="acct-text">
          <strong title={name || email}>{name || email.split("@")[0]}</strong>
          <span title={email}>{email}</span>
        </span>
      </div>
      <form action={logOutAction}>
        <button type="submit" className="acct-out">Sign out</button>
      </form>
    </div>
  );
}

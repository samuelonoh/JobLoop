// Server-side only, for the same reason as lib/session.ts.
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./db";
import { hashPassword, verifyPassword, needsRehash, passwordFault, emailFault, normaliseEmail } from "./password";
import { createSession, destroyAllSessions, sameSecret } from "./session";
import { sendEmail, mailerConfigured } from "./mailer";

// What signing up, signing in and resetting a password actually do.
//
// Kept out of the route files so each one can be tested without a browser,
// and so the security decisions sit together where they can be read as a set
// rather than discovered one file at a time.

export type AuthResult = { ok: true } | { ok: false; fault: string };

// ---------------------------------------------------------------------------
// Who is allowed to create an account
// ---------------------------------------------------------------------------

// One install, one set of API keys, and every account's AI calls bill them.
// On a public URL that makes open signup a standing invitation to spend
// somebody else's money, so signing up can be put behind a code.
//
// Unset, signup is open — which is right on localhost, where the only person
// who can reach it is the one running it. Set, the code is required, and
// `scripts/tunnel.sh` and the README both say to set it before the address
// goes anywhere.

export function signupIsOpen(): boolean {
  return !process.env.SIGNUP_CODE;
}

/** Is this the invite code? Compared in constant time: a code is a shared
 *  secret, and `===` returns as soon as two bytes differ. */
function inviteAccepted(given: string): boolean {
  const expected = process.env.SIGNUP_CODE;
  if (!expected) return true;              // no code configured, signup is open
  return sameSecret(given.trim(), expected);
}

/** How many wrong passwords before an account stops accepting attempts, and
 *  for how long.
 *
 *  Counted per account rather than per IP: the thing being protected is one
 *  password, and an attacker changes IP for free. The cost of this is that
 *  somebody can lock another person out by guessing at their address — which
 *  is why it is minutes, not hours, and why the lock does not survive a
 *  successful password reset. */
const MAX_ATTEMPTS = 8;
const LOCK_MINUTES = 15;

/** Reset links are short-lived and single use. An hour is long enough to
 *  read an email and act on it, short enough that a link left in a mailbox is
 *  not a standing key to the account. */
const RESET_TTL_MS = 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Where the app is reachable, for links inside emails.
 *
 *  A link is only useful if it points at the host the person actually uses,
 *  and that is not something the server can work out on its own. */
export function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

// ---------------------------------------------------------------------------
// Signing up
// ---------------------------------------------------------------------------

export async function signUp(input: {
  email: string;
  password: string;
  name?: string;
  invite?: string;
  userAgent?: string;
}): Promise<AuthResult> {
  const email = normaliseEmail(input.email);

  // Checked before anything else, so a wrong code costs nothing to refuse and
  // tells the caller nothing about which addresses already exist.
  if (!inviteAccepted(input.invite ?? "")) {
    return { ok: false, fault: "That invite code is not right. Ask whoever runs this install for one." };
  }

  const badEmail = emailFault(email);
  if (badEmail) return { ok: false, fault: badEmail };

  const badPassword = passwordFault(input.password, email);
  if (badPassword) return { ok: false, fault: badPassword };

  const passwordHash = await hashPassword(input.password);
  const name = (input.name ?? "").trim().slice(0, 120);

  let user: { id: string };
  try {
    user = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash,
        // Every account starts with a profile, so nothing in the app has to
        // handle "signed in but no profile row yet".
        profile: { create: { fullName: name, email } },
      },
      select: { id: true },
    });
  } catch (e) {
    // The unique index on email is what actually settles a race between two
    // simultaneous signups; this turns it into a sentence.
    if (String(e).includes("Unique constraint")) {
      return { ok: false, fault: "There is already an account with that email. Sign in instead, or reset the password." };
    }
    throw e;
  }

  await createSession(user.id, input.userAgent ?? "");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Signing in
// ---------------------------------------------------------------------------

export async function logIn(input: {
  email: string;
  password: string;
  userAgent?: string;
}): Promise<AuthResult> {
  const email = normaliseEmail(input.email);

  // One message for every failure below. Saying "no such account" tells an
  // attacker which addresses are worth attacking, and tells anyone who
  // obtains a list of emails which of them use this app.
  const REFUSED = "That email and password do not match an account.";

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, failedLogins: true, lockedUntil: true },
  });

  if (!user) {
    // Spend roughly the time a real verification would, so the response time
    // does not reveal whether the address exists.
    await verifyPassword(input.password, await hashPassword("decoy-work-so-timing-matches"));
    return { ok: false, fault: REFUSED };
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
    return { ok: false, fault: `Too many attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}, or reset your password.` };
  }

  const good = await verifyPassword(input.password, user.passwordHash);

  if (!good) {
    const failed = user.failedLogins + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLogins: failed,
        lockedUntil: failed >= MAX_ATTEMPTS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      },
    });
    return { ok: false, fault: REFUSED };
  }

  // Correct password: clear the count, and quietly strengthen an old hash
  // while the plaintext is in hand — the only moment it ever can be.
  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLogins: 0,
      lockedUntil: null,
      ...(needsRehash(user.passwordHash) ? { passwordHash: await hashPassword(input.password) } : {}),
    },
  });

  await createSession(user.id, input.userAgent ?? "");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Forgotten passwords
// ---------------------------------------------------------------------------

export type ResetRequest = {
  /** Always true to the caller: whether an account exists is not disclosed. */
  ok: true;
  /** True when the link was emailed. False means it went to the server log
   *  instead, and the page says to ask whoever runs the install. */
  emailed: boolean;
};

export async function requestReset(email: string): Promise<ResetRequest> {
  const user = await prisma.user.findUnique({
    where: { email: normaliseEmail(email) },
    select: { id: true, email: true },
  });

  // No account: say nothing different. The page's message is identical either
  // way, so this cannot be used to test which addresses are registered.
  if (!user) return { ok: true, emailed: mailerConfigured() };

  // Any earlier link stops working the moment a new one is asked for.
  await prisma.passwordReset.deleteMany({ where: { userId: user.id, usedAt: null } });

  const token = randomBytes(32).toString("base64url");
  await prisma.passwordReset.create({
    data: {
      tokenHash: hashToken(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + RESET_TTL_MS),
    },
  });

  const link = `${appUrl()}/reset?token=${token}`;

  if (mailerConfigured()) {
    try {
      await sendEmail(
        user.email,
        "Reset your JobLoop password",
        `Someone asked to reset the password on your JobLoop account.\n\n` +
        `Open this link within the hour to choose a new one:\n\n${link}\n\n` +
        `If that was not you, nothing has changed and you can ignore this.\n`,
      );
      return { ok: true, emailed: true };
    } catch (e) {
      console.error("[jobloop] reset email failed to send:", String(e));
      // Fall through: the link still has to reach somebody, and the server
      // log is the one place only the operator can read.
    }
  }

  // The link is NEVER returned to the browser.
  //
  // An earlier version showed it on the page when no mail server was
  // configured, reasoning that a self-hosted install has one user and the
  // person reading the screen is the account. That stopped being true the
  // moment a second person had an account: anyone could type somebody else's
  // address into the forgot form and be handed a working link to their
  // account. It was an account takeover with no credential needed.
  //
  // So it goes to the server log, which only whoever runs the install can
  // read, and they pass it on — or use `npm run account:password`.
  console.log(
    `[jobloop] password reset requested for ${user.email}\n` +
    `          no SMTP configured, so the link was not sent. Valid for one hour:\n` +
    `          ${link}`,
  );

  return { ok: true, emailed: false };
}

export type ResetCheck =
  | { ok: true; userId: string }
  | { ok: false; fault: string };

/** Is this reset token real, unexpired and unused? */
export async function checkResetToken(token: string): Promise<ResetCheck> {
  if (!token) return { ok: false, fault: "That link is missing its token." };

  const row = await prisma.passwordReset.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });

  const EXPIRED = "That link has expired or has already been used. Ask for a new one.";
  if (!row) return { ok: false, fault: EXPIRED };
  if (row.usedAt) return { ok: false, fault: EXPIRED };
  if (row.expiresAt.getTime() <= Date.now()) return { ok: false, fault: EXPIRED };

  return { ok: true, userId: row.userId };
}

export async function resetPassword(token: string, password: string): Promise<AuthResult> {
  const check = await checkResetToken(token);
  if (!check.ok) return { ok: false, fault: check.fault };

  const user = await prisma.user.findUnique({ where: { id: check.userId }, select: { email: true } });
  const bad = passwordFault(password, user?.email ?? "");
  if (bad) return { ok: false, fault: bad };

  const passwordHash = await hashPassword(password);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: check.userId },
      // A reset clears the lockout too: someone who proved control of the
      // mailbox should not still be shut out by an attacker's guesses.
      data: { passwordHash, failedLogins: 0, lockedUntil: null },
    }),
    prisma.passwordReset.updateMany({
      where: { tokenHash: hashToken(token) },
      data: { usedAt: new Date() },
    }),
  ]);

  // Changing a password usually means evicting somebody. Every other browser
  // is signed out, including the attacker's.
  await destroyAllSessions(check.userId);

  return { ok: true };
}

/** Change a password from inside the app, where the current one is known. */
export async function changePassword(userId: string, current: string, next: string): Promise<AuthResult> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, passwordHash: true } });
  if (!user) return { ok: false, fault: "That account no longer exists." };

  if (!(await verifyPassword(current, user.passwordHash))) {
    return { ok: false, fault: "Your current password is not right." };
  }
  const bad = passwordFault(next, user.email);
  if (bad) return { ok: false, fault: bad };

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(next), failedLogins: 0, lockedUntil: null },
  });
  await destroyAllSessions(userId);
  return { ok: true };
}

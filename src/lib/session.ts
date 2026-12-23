// Server-side only. It reads cookies through next/headers and talks to
// Prisma, both of which fail loudly in a client component, so the
// `server-only` package would add a guard that is already there — and it
// cannot be imported by the test runner, which has no bundler.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";
import { PrismaClient } from "@prisma/client";
import { COOKIE } from "./cookie";

// Sessions.
//
// A random 256-bit token in an httpOnly cookie, and only its SHA-256 in the
// database. The token is long enough that guessing is not a threat, so the
// hash is there for a different reason: a leaked database backup contains no
// usable sessions. SHA-256 rather than scrypt is right here precisely because
// the input is already high-entropy — there is nothing to brute force, and a
// slow hash on every request would only cost us.
//
// This file does not import ./db, because ./db imports this one to find out
// who is asking. It talks to Prisma directly, and only ever to tables that
// belong to no tenant.

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
const client = globalForPrisma.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = client;

/** How long a session lasts without being used. Long enough that a job search
 *  spanning weeks does not keep logging you out, short enough that an
 *  abandoned browser does not stay open forever. */
const LIFETIME_DAYS = 30;
const LIFETIME_MS = LIFETIME_DAYS * 24 * 60 * 60 * 1000;

/** Renew the cookie and row when a session is more than this old, so an
 *  active user is never logged out mid-task, without writing to the database
 *  on every single request. */
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Whether cookies must be HTTPS-only.
 *
 *  Secure cookies are not sent over plain HTTP, so forcing it in development
 *  would break localhost entirely. In production it is not optional: without
 *  it the session token travels in clear text on any downgraded request. */
function secureCookies(): boolean {
  return process.env.NODE_ENV === "production";
}

export type SessionUser = {
  id: string;
  email: string;
  name: string;
};

/** Start a session and set the cookie. Returns the session row's id. */
export async function createSession(userId: string, userAgent = ""): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + LIFETIME_MS);

  const row = await client.session.create({
    data: { tokenHash: hashToken(token), userId, expiresAt, userAgent: userAgent.slice(0, 300) },
  });

  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,            // unreadable from JavaScript, so XSS cannot lift it
    secure: secureCookies(),
    sameSite: "lax",           // survives a normal link in, blocks cross-site POSTs
    path: "/",
    expires: expiresAt,
  });
  return row.id;
}

/** Read the session cookie and return the account it belongs to.
 *
 *  Memoised per request: the middleware, the layout and every server action
 *  in one render would otherwise each hit the database. */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;

  const row = await client.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      expiresAt: true,
      user: { select: { id: true, email: true, name: true } },
    },
  });
  if (!row) return null;

  if (row.expiresAt.getTime() <= Date.now()) {
    // Expired rows are deleted on sight rather than swept on a schedule;
    // whoever presents one is exactly who should pay for cleaning it up.
    await client.session.delete({ where: { id: row.id } }).catch(() => {});
    return null;
  }

  return row.user;
});

/** The signed-in account's id, or null. */
export async function currentUserId(): Promise<string | null> {
  return (await currentUser())?.id ?? null;
}

/** Extend a session that is being used, so active accounts are not logged out
 *  on a fixed clock. Safe to call on any request; it writes rarely. */
export async function touchSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return;

  const tokenHash = hashToken(token);
  const row = await client.session.findUnique({ where: { tokenHash }, select: { id: true, expiresAt: true } });
  if (!row) return;

  const remaining = row.expiresAt.getTime() - Date.now();
  if (remaining > LIFETIME_MS - RENEW_AFTER_MS) return;   // renewed recently

  const expiresAt = new Date(Date.now() + LIFETIME_MS);
  await client.session.update({ where: { id: row.id }, data: { expiresAt } }).catch(() => {});
  jar.set(COOKIE, token, {
    httpOnly: true, secure: secureCookies(), sameSite: "lax", path: "/", expires: expiresAt,
  });
}

/** End this browser's session and clear the cookie. */
export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    await client.session.deleteMany({ where: { tokenHash: hashToken(token) } }).catch(() => {});
  }
  jar.delete(COOKIE);
}

/** End every session for an account. Used after a password change, because
 *  the point of changing a password is usually to evict somebody. */
export async function destroyAllSessions(userId: string): Promise<void> {
  await client.session.deleteMany({ where: { userId } });
}

/** Compare two secrets without revealing how much of one was right. */
export function sameSecret(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  if (x.length === y.length) return timingSafeEqual(x, y);
  return diff === 0;
}

export { COOKIE };

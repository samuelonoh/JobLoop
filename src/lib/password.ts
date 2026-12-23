import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

// Password storage.
//
// scrypt from Node's own crypto, so there is no native dependency to build and
// nothing to go stale. It is memory-hard, which is the property that matters:
// a GPU farm gets far less advantage against it than against a plain hash.
//
// Stored as a single self-describing string:
//
//   scrypt$16384$8$1$<salt-hex>$<hash-hex>
//
// The parameters travel with the hash, so raising the cost later does not
// invalidate existing passwords — an old hash still verifies under its own
// parameters, and `needsRehash` says when to upgrade it on next login.

const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/** Cost parameters for new hashes. N is the work factor; 16384 keeps a hash
 *  around 50-100ms on a normal server, which is slow enough to matter to an
 *  attacker and fast enough that nobody notices logging in. */
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;
const SALT_BYTES = 16;
// scrypt's default maxmem (32MB) is below what N=16384, r=8 needs.
const MAXMEM = 64 * 1024 * 1024;

/** A hash no password can ever produce, for accounts that must not be logged
 *  into — the pre-accounts owner row created by the migration. */
export const UNUSABLE = "!";

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await scryptAsync(password.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

/** Check a password against a stored hash.
 *
 *  Returns false rather than throwing for anything malformed, because a
 *  corrupt row must fail closed, not crash the login route. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!stored || stored === UNUSABLE) return false;

  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  // Refuse absurd parameters from a tampered row: they would be a denial of
  // service against our own process, not a security win.
  if (n < 1024 || n > 1 << 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4], "hex");
    expected = Buffer.from(parts[5], "hex");
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;

  try {
    const actual = await scryptAsync(password.normalize("NFKC"), salt, expected.length, {
      N: n, r, p, maxmem: Math.max(MAXMEM, 128 * n * r * 2),
    });
    // Lengths are equal by construction, but timingSafeEqual throws if not.
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** True when a hash was made with weaker parameters than we now use, so it
 *  can be quietly upgraded while the plaintext is in hand at login. */
export function needsRehash(stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return true;
  return Number(parts[1]) < N || Number(parts[2]) < R;
}

export type PasswordFault = string | null;

/** Whether a password is allowed, and why not.
 *
 *  Length is the only rule that reliably helps. Composition rules ("one
 *  capital, one symbol") push people towards Password1! and are worse than
 *  useless, so the other checks here are about the two failures that actually
 *  get accounts taken: an obvious password, and one that is just their email. */
export function passwordFault(password: string, email = ""): PasswordFault {
  if (password.length < 10) return "Use at least 10 characters. Length is what makes a password hard to guess.";
  if (password.length > 200) return "That is longer than 200 characters.";

  const flat = password.toLowerCase();
  const local = email.toLowerCase().split("@")[0];
  if (local.length >= 3 && flat.includes(local)) return "Don't use your email address in your password.";

  const OBVIOUS = ["password", "123456", "qwerty", "letmein", "welcome", "admin", "iloveyou", "jobloop"];
  for (const bad of OBVIOUS) if (flat.includes(bad)) return `"${bad}" is one of the first things anyone tries.`;

  if (/^(.)\1+$/.test(password)) return "That is the same character repeated.";
  return null;
}

/** Normalise an email for storage and comparison. Addresses are
 *  case-insensitive in practice, and storing one casing stops two accounts
 *  existing for the same person. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** A deliberately loose check — the only real proof an address works is that
 *  mail sent to it arrives, and rejecting valid-but-unusual addresses is a
 *  worse failure than accepting a typo. */
export function emailFault(email: string): PasswordFault {
  const e = normaliseEmail(email);
  if (!e) return "Enter your email address.";
  if (e.length > 254) return "That address is too long.";
  if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(e)) return "That does not look like an email address.";
  return null;
}

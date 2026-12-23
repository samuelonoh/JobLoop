"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { signUp, logIn, requestReset, resetPassword } from "@/lib/auth";
import { destroySession } from "@/lib/session";

// Form targets for the sign-in pages.
//
// Each one sends the person back to the page they came from with a readable
// reason when something is wrong, rather than throwing. A failed sign-in is a
// normal event, not an error.

/** Where to go after signing in. Only ever a path on this site: an open
 *  redirect would let a link that looks like ours bounce someone to a copy of
 *  the sign-in page on somebody else's domain. */
function safeNext(raw: string | null): string {
  if (!raw) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}

async function agent(): Promise<string> {
  return (await headers()).get("user-agent") ?? "";
}

function back(page: string, fault: string, extra: Record<string, string> = {}): never {
  const q = new URLSearchParams({ error: fault, ...extra });
  redirect(`${page}?${q}`);
}

export async function signUpAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const name = String(formData.get("name") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const invite = String(formData.get("invite") ?? "");
  const next = safeNext(String(formData.get("next") ?? "") || null);

  if (password !== confirm) back("/signup", "Those two passwords are not the same.", { email, name });

  // The code itself is never echoed back in the URL, unlike the name and
  // email: it is a shared secret, and query strings end up in history and logs.
  const res = await signUp({ email, password, name, invite, userAgent: await agent() });
  if (!res.ok) back("/signup", res.fault, { email, name });

  redirect(next);
}

export async function logInAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const next = safeNext(String(formData.get("next") ?? "") || null);

  const res = await logIn({ email, password, userAgent: await agent() });
  if (!res.ok) back("/login", res.fault, { email, ...(next !== "/" ? { next } : {}) });

  redirect(next);
}

export async function logOutAction() {
  await destroySession();
  redirect("/login?signedout=1");
}

export async function forgotAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const res = await requestReset(email);

  // The message is the same whether or not that address has an account, so
  // this form cannot be used to find out who is registered. The link itself
  // never comes back here — see requestReset.
  const q = new URLSearchParams({ sent: "1" });
  if (!res.emailed) q.set("nomail", "1");
  redirect(`/forgot?${q}`);
}

export async function resetAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password !== confirm) back("/reset", "Those two passwords are not the same.", { token });

  const res = await resetPassword(token, password);
  if (!res.ok) back("/reset", res.fault, { token });

  // Every session was just destroyed, including any the attacker had. Sign in
  // again with the new password rather than being quietly let through.
  redirect("/login?reset=1");
}

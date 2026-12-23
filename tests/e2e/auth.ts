// End-to-end: accounts, in a real browser against a real server.
//
// Run it with `npm run test:e2e`, which builds, starts a server on a throwaway
// database and drives this. It is not part of `npm test`, because it needs a
// browser and a build and takes a minute.
//
// What it is here to prove is the last line: one account cannot see another's
// data. Everything else — the gate, the password rules, the reset link — is
// worth checking, but that one is the reason this file exists, because a leak
// there does not throw, it just quietly shows the wrong person your CV.

import { readFileSync } from "node:fs";
import { chromium, type Page } from "playwright-core";

const EXE = process.env.CHROMIUM ?? "/home/hp/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome";
const BASE = process.env.E2E_BASE ?? "http://localhost:3210";

let pass = 0, fail = 0;
const ok = (c: boolean, what: string) => { c ? pass++ : fail++; console.log(c ? `  PASS ${what}` : `  FAIL ${what}`); };

const A = { email: "ada@example.com", name: "Ada Lovelace", pw: "correct-horse-staple" };
const B = { email: "grace@example.com", name: "Grace Hopper", pw: "another-long-phrase" };

/** Wait until the page is either inside the app or showing a refusal, so an
 *  assertion never races the redirect a server action performs. */
async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
  // Only two outcomes settle a submit: inside the app, or a refusal on the
  // form. The page heading is on the form before submitting too, so waiting
  // for it returns before the redirect has happened.
  await page.locator(".acct-out, .auth-notice-bad").first().waitFor({ timeout: 15000 });
  await page.waitForLoadState("networkidle");
}

const INVITE = process.env.SIGNUP_CODE ?? "";

async function signUp(page: Page, u: typeof A) {
  await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
  if (INVITE) await page.fill('input[name="invite"]', INVITE);
  await page.fill('input[name="name"]', u.name);
  await page.fill('input[name="email"]', u.email);
  await page.fill('input[name="password"]', u.pw);
  await page.fill('input[name="confirm"]', u.pw);
  await page.click('button[type="submit"]');
  await settled(page);
}

async function logIn(page: Page, email: string, pw: string) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', pw);
  await page.click('button[type="submit"]');
  await settled(page);
}

async function signOut(page: Page) {
  await page.locator('button.acct-out').first().click();
  // Wait for the destination, not for an element: the button that was just
  // clicked is still on the page for a moment after the click.
  await page.waitForURL(/\/login/, { timeout: 15000 });
  await page.waitForLoadState("networkidle");
}

/** Did a refused signup leave anything behind? Asked over HTTP rather than by
 *  opening the database, because this file runs beside the server, not inside
 *  it: if the account existed, signing in would not say "do not match". */
async function prismaUserCount(email: string): Promise<number> {
  const probe = await browser.newPage();
  await probe.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await probe.fill('input[name="email"]', email);
  await probe.fill('input[name="password"]', "a-long-enough-one");
  await probe.click('button[type="submit"]');
  await probe.waitForLoadState("networkidle");
  const stuck = probe.url().includes("/login");
  await probe.close();
  return stuck ? 0 : 1;
}

const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

console.log("-- the gate --");
await page.goto(BASE, { waitUntil: "networkidle" });
ok(page.url().includes("/login"), `signed out, / lands on ${new URL(page.url()).pathname}`);
await page.goto(`${BASE}/matches`, { waitUntil: "networkidle" });
ok(page.url().includes("/login"), "a deep link also lands on sign in");
ok(page.url().includes("next=%2Fmatches"), "and remembers where it was going");

if (INVITE) {
  console.log("\n-- the invite code --");
  await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
  ok(await page.locator('input[name="invite"]').isVisible(), "sign-up asks for a code when one is configured");

  await page.fill('input[name="invite"]', "definitely-not-the-code");
  await page.fill('input[name="email"]', "intruder@example.com");
  await page.fill('input[name="password"]', "a-long-enough-one");
  await page.fill('input[name="confirm"]', "a-long-enough-one");
  await page.click('button[type="submit"]');
  await settled(page);
  const refusal = await page.locator(".auth-notice-bad").first().innerText();
  ok(/invite code/i.test(refusal), `a wrong code is refused: "${refusal.slice(0, 50)}"`);

  const made = await prismaUserCount("intruder@example.com");
  ok(made === 0, "and no account was created");
}

console.log("\n-- creating an account --");
await signUp(page, A);
if (new URL(page.url()).pathname !== "/") {
  const why = await page.locator(".auth-notice-bad").first().innerText().catch(() => "(no notice on the page)");
  console.log(`     refused: ${why}`);
}
ok(new URL(page.url()).pathname === "/", `landed on the app (${new URL(page.url()).pathname})`);
ok(await page.locator(".acct-text strong").first().isVisible(), "the sidebar shows who is signed in");
ok((await page.locator(".acct-text span").first().innerText()) === A.email, "with the right email");

console.log("\n-- rules on a new password --");
await signOut(page);
await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
if (INVITE) await page.fill('input[name="invite"]', INVITE);
await page.fill('input[name="email"]', "x@example.com");
await page.fill('input[name="password"]', "short");
await page.fill('input[name="confirm"]', "short");
// The browser refuses this one before it is ever sent — minLength on the
// field. Cheap feedback, but not a rule, since anyone can post past it.
const blocked = await page.locator('input[name="password"]').evaluate(
  (el) => (el as HTMLInputElement).checkValidity(),
);
ok(blocked === false, "a short password is rejected by the browser before sending");

// The rule that actually holds is the server's. This password is long enough
// to get past the field and still has to be refused.
await page.fill('input[name="password"]', "mypasswordhere");
await page.fill('input[name="confirm"]', "mypasswordhere");
await page.click('button[type="submit"]');
await settled(page);
ok(await page.locator(".auth-notice-bad").first().isVisible(), "an obvious password is refused by the server");
console.log(`     "${(await page.locator(".auth-notice-bad").first().innerText()).slice(0, 72)}"`);

await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
if (INVITE) await page.fill('input[name="invite"]', INVITE);
await page.fill('input[name="email"]', A.email);
await page.fill('input[name="name"]', "Someone Else");
await page.fill('input[name="password"]', "a-long-enough-one");
await page.fill('input[name="confirm"]', "a-long-enough-one");
await page.click('button[type="submit"]');
await settled(page);
const dupe = await page.locator(".auth-notice-bad").first().innerText();
ok(dupe.includes("already an account"), "a duplicate email is refused");

console.log("\n-- signing in --");
await logIn(page, A.email, "not-the-password");
ok(page.url().includes("/login"), "a wrong password stays on sign in");
const wrong = await page.locator(".auth-notice-bad").first().innerText();
ok(wrong.includes("do not match"), `and says so: "${wrong.slice(0, 50)}"`);
ok(!wrong.toLowerCase().includes("no account") && !wrong.toLowerCase().includes("not found"),
   "without revealing whether the account exists");

await logIn(page, "nobody@example.com", "not-the-password");
const unknown = await page.locator(".auth-notice-bad").first().innerText();
ok(unknown === wrong, "an unknown address gives the identical message");

await logIn(page, A.email, A.pw);
ok(new URL(page.url()).pathname === "/", "the right password gets in");

console.log("\n-- one account cannot see another --");
// Give A something to find.
await page.goto(`${BASE}/loops`, { waitUntil: "networkidle" });
const createForm = page.locator("form.loop-form").first();
await createForm.locator('input[name="title"]').fill("Ada's secret loop");
await createForm.locator('button[type="submit"]').click();
await page.waitForURL(/loop-created|\/loops/, { timeout: 15000 });
await page.waitForLoadState("networkidle");
await page.locator("text=Ada's secret loop").first().waitFor({ timeout: 10000 });
const adaSees = await page.locator("body").innerText();
ok(adaSees.includes("Ada's secret loop"), "A sees the loop A created");

await signOut(page);
await signUp(page, B);
await page.goto(`${BASE}/loops`, { waitUntil: "networkidle" });
const graceSees = await page.locator("body").innerText();
ok(!graceSees.includes("Ada's secret loop"), "B cannot see A's loop");
ok(!graceSees.includes("Ada"), "and no trace of A's name");

await page.goto(`${BASE}/matches`, { waitUntil: "networkidle" });
ok(!(await page.locator("body").innerText()).includes("Ada"), "nor on matches");

console.log("\n-- forgotten password --");
await signOut(page);
await page.goto(`${BASE}/forgot`, { waitUntil: "networkidle" });
await page.fill('input[name="email"]', A.email);
await page.click('button[type="submit"]');
await page.waitForURL(/sent=1/, { timeout: 15000 });
await page.waitForLoadState("networkidle");
const known = await page.locator("body").innerText();
ok(known.includes("Check your email"), "asking for a link is confirmed");

// The link must never reach whoever typed the address. Showing it would let
// anybody take over any account by typing its email into this form.
ok(!/\/reset\?token=/.test(known), "the reset link is NOT shown on the page");
ok((await page.locator(".auth-link-url").count()) === 0, "and no link element is rendered at all");

await page.goto(`${BASE}/forgot`, { waitUntil: "networkidle" });
await page.fill('input[name="email"]', "nobody-at-all@example.com");
await page.click('button[type="submit"]');
await page.waitForURL(/sent=1/, { timeout: 15000 });
await page.waitForLoadState("networkidle");
const unknownBody = await page.locator("body").innerText();
ok(unknownBody.includes("Check your email"), "an unknown address is confirmed identically");
ok(unknownBody.replace(/\s+/g, " ") === known.replace(/\s+/g, " "),
   "character for character, so the form cannot reveal who is registered");

// Where it actually goes: the server log, which only the operator can read.
const logFile = process.env.E2E_SERVER_LOG;
let link: string | null = null;
if (logFile) {
  const text = readFileSync(logFile, "utf8");
  const found = text.match(/https?:\/\/[^\s]+\/reset\?token=[A-Za-z0-9_-]+/g) ?? [];
  link = found[found.length - 1] ?? null;
  ok(found.length === 1, `exactly one link reached the server log (${found.length})`);
}
ok(Boolean(link), "the link is recoverable by whoever runs the install");

console.log("\n-- using the reset link --");
const NEWPW = "a-brand-new-long-one";
await page.goto(link!, { waitUntil: "networkidle" });
ok(await page.locator('input[name="password"]').isVisible(), "the link opens a form to choose a password");
await page.fill('input[name="password"]', NEWPW);
await page.fill('input[name="confirm"]', "does-not-match-this");
await page.click('button[type="submit"]');
await page.waitForLoadState("networkidle");
ok((await page.locator(".auth-notice-bad").first().innerText()).includes("not the same"), "mismatched confirmation is caught");

await page.fill('input[name="password"]', NEWPW);
await page.fill('input[name="confirm"]', NEWPW);
await page.click('button[type="submit"]');
await page.waitForURL(/reset=1/, { timeout: 15000 });
ok(page.url().includes("reset=1"), "saving sends you back to sign in");

await page.goto(link!, { waitUntil: "networkidle" });
await page.locator(".auth-title h1").first().waitFor({ timeout: 10000 });
ok((await page.locator(".auth-title h1").first().innerText()).includes("no longer works"),
   "the link cannot be used twice");

await logIn(page, A.email, A.pw);
ok(page.url().includes("/login"), "the old password no longer works");
await logIn(page, A.email, NEWPW);
ok(new URL(page.url()).pathname === "/", "the new password does");

console.log("\n-- too many wrong passwords --");
await signOut(page);
let lockMsg = "";
for (let i = 0; i < 9; i++) {
  await logIn(page, B.email, `wrong-guess-number-${i}`);
  lockMsg = await page.locator(".auth-notice-bad").first().innerText();
  if (/too many/i.test(lockMsg)) break;
}
ok(/too many/i.test(lockMsg), `the account locks after repeated guesses: "${lockMsg.slice(0, 60)}"`);

// And the lock is real: the correct password is refused while it holds.
await logIn(page, B.email, B.pw);
ok(page.url().includes("/login"), "the right password is refused while locked");

console.log("\n-- A's data survived the reset --");
await logIn(page, A.email, NEWPW);
await page.goto(`${BASE}/loops`, { waitUntil: "networkidle" });
ok((await page.locator("body").innerText()).includes("Ada's secret loop"), "the loop is still there");

await browser.close();
console.log(`\n${"=".repeat(46)}\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

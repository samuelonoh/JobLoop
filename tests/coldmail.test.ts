import { mailFault, signature, SHAPE, CRAFT } from "@/lib/coldmail";

const WHO = { fullName: "Joshua Akinbode", jobTitle: "Senior React Full-stack Developer" };
const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);
const caught = (body: string, expect: RegExp, what: string) => {
  const f = mailFault(body, WHO);
  ok(Boolean(f && expect.test(f)), `${what}${f ? ` — "${f.slice(0, 72)}…"` : " — NOT CAUGHT"}`);
};

// The email the app actually produced, verbatim from the screenshot.
const SHIPPED =
  "Lemon.io's focus on connecting skilled developers with startups aligns with my experience in building " +
  "robust solutions. At Adept Engineering, I developed an AI proposal engine in Python that reduced proposal " +
  "turnaround time by 85%, streamlining client communications. Can you share how the team collaborates on " +
  "projects during the first six months?";

// What it should have looked like.
const GOOD = `Hi there,

I'm writing about the Senior React Full-stack Developer role on your careers page.

At Adept Engineering I rebuilt the client portal in React and TypeScript, cutting page load from 4.2s to under 1s for about 3,000 monthly users.

I've worked across React and Node for six years, most of it on products with a small team owning the whole stack.

Worth a short call this week? Happy to send my CV over either way.

Best,
Joshua Akinbode`;

async function main() {
  console.log("-- the email that shipped --");
  const f = mailFault(SHIPPED, WHO);
  ok(Boolean(f), `rejected${f ? `: "${f}"` : " — NOT REJECTED, which is the bug"}`);

  console.log("\n-- each failure caught on its own --");
  caught(GOOD.replace("Hi there,\n\n", ""), /greeting/i, "missing greeting");
  caught(GOOD.replace("\n\nBest,\nJoshua Akinbode", ""), /not signed/i, "missing sign-off");
  caught(GOOD.replace("Senior React Full-stack Developer role", "role"), /names the role/i, "role never named");
  caught(
    GOOD.replace("Worth a short call this week? Happy to send my CV over either way.", "I look forward to it."),
    /no ask/i, "no ask");
  caught(GOOD.replace(/\n\n/g, "\n"), /one block/i, "one dense block");
  caught(GOOD.replace("I'm writing about", "I hope this email finds you well. I'm writing about"),
    /hope this email finds you well/i, "banned opener");
  caught(GOOD.replace("rebuilt the client portal", "built robust solutions and rebuilt the client portal"),
    /robust solutions/i, "banned filler phrase");
  caught("Hi there,\n\nSenior React Full-stack Developer?\n\nBest,\nJoshua Akinbode", /only \d+ words/i, "far too short");
  caught(GOOD.replace("Best,", "x ".repeat(200) + "\n\nBest,"), /\d+ words/i, "far too long");

  console.log("\n-- a good email passes --");
  const clean = mailFault(GOOD, WHO);
  ok(clean === null, clean ? `FAILED with "${clean}"` : "accepted with no fault");

  console.log("\n-- signature is appended, never drafted --");
  ok(signature({ fullName: "A", email: "a@b.com", phone: "0801" }) === "\na@b.com · 0801", "email and phone joined");
  ok(signature({ fullName: "A", email: "", phone: "" }) === "", "nothing added when the profile is empty");
  ok(CRAFT.join(" ").includes("do not write a phone number"), "the model is told not to invent contact details");
  ok(SHAPE.length === 6, `${SHAPE.length} ordered beats defined`);
}
main();

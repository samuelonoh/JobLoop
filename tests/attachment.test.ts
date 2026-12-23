import { dbAsOwner, prisma, runAs, SELF } from "@/lib/db";
import { attachmentOptions, renderAttachment } from "@/lib/attachment";
import { ANGLES, angle, attachRule } from "@/lib/coldmail";

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);

async function main() {
  // A test has no request, so it works as the oldest account explicitly.
  const db = await dbAsOwner();
  console.log("-- who gets a CV, and who does not --");
  ok(angle("recruiter").attach === true, "recruiter: attach — reading it is their job");
  ok(angle("hiring-manager").attach === true, "hiring manager: attach");
  ok(angle("founder").attach === false, "founder: no attachment from a stranger");
  ok(angle("followup-applied").attach === false, "already applied: they have it already");
  ok(angle("referral").attach === false, "referral: nobody forwards an attachment");
  ok(ANGLES.every((a) => a.attachWhy.length > 20), "every angle explains its choice");

  console.log("\n-- the words must match what is sent --");
  const on = attachRule(true).toLowerCase();
  const off = attachRule(false).toLowerCase();
  ok(on.includes("attached") && on.includes("never offer to send"), "attached: refer to it, never offer it");
  ok(off.includes("offer to send") && off.includes("please find attached"), "not attached: offer it, never claim it");
  ok(on !== off, "the two instructions differ");

  console.log("\n-- picking the file --");
  const match = await db.match.findFirst({ select: { id: true, title: true, company: true } });
  if (!match) { console.log("  SKIP no matches in the database"); return; }

  const before = await attachmentOptions(match.id, "Joshua Akinbode");
  console.log(`  options without a tailoring: ${before.map((o) => o.label).join(", ") || "(none)"}`);

  // A tailored CV for this exact job must outrank every saved variant.
  const t = await db.tailoring.create({
    data: { userId: SELF, matchId: match.id, jobTitle: match.title, company: match.company || "Test Co",
            resume: "JOSHUA AKINBODE\nEngineer\n\nEXPERIENCE\nAdept Engineering — built things.", tailored: true },
  });
  const after = await attachmentOptions(match.id, "Joshua Akinbode");
  ok(after[0]?.src === "tailoring", `tailored CV ranked first (got ${after[0]?.src})`);
  ok(after.length === before.length + 1, "it was added, nothing was lost");
  ok(/\.pdf$/.test(after[0].filename), `filename ends .pdf (${after[0].filename})`);
  ok(!/[^a-z0-9.\-]/.test(after[0].filename), `filename is safe for a mail client (${after[0].filename})`);

  console.log("\n-- rendering it --");
  const pdf = await renderAttachment("tailoring", t.id);
  ok(!!pdf, "a PDF came back");
  ok(!!pdf && pdf.bytes.length > 1000, `it has real content (${pdf?.bytes.length} bytes)`);
  const head = pdf ? String.fromCharCode(...pdf.bytes.slice(0, 5)) : "";
  ok(head === "%PDF-", `it really is a PDF (header "${head}")`);
  ok((await renderAttachment("tailoring", "does-not-exist")) === null, "a missing id returns null, not a broken file");
  ok((await renderAttachment("nonsense", "x")) === null, "an unknown source returns null");

  await db.tailoring.delete({ where: { id: t.id } });
  console.log("\ncleaned up. tailorings left:", await db.tailoring.count());
}
const owner = await prisma.user.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
if (!owner) {
  console.log("  SKIP no account in the database — run: npm run account:create");
} else {
  // attachmentOptions reaches the database through the request-scoped client,
  // so the whole suite runs as one account rather than only its own queries.
  await runAs(owner.id, main);
}

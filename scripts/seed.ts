// One-time seed: give the oldest account a Profile row and a sample loop.
// Edit cvText to your real CV, then: npm run seed
//
// A script has no request and therefore no session, so it names the account
// it means rather than relying on the usual request-scoped `db`.
import { dbAsOwner, SELF } from "../src/lib/db";

const db = await dbAsOwner();

await db.profile.upsert({
  where: { userId: SELF },
  update: {},
  create: {
    userId: SELF,
    fullName: "Your Name",
    email: "you@example.com",
    cvText:
      "Paste your CV as plain text here. Skills, experience, years, stack. " +
      "The matcher reads this to score jobs.",
    answers: JSON.stringify([
      { q: "Years of experience?", a: "5" },
      { q: "Work authorization?", a: "Citizen" },
    ]),
  },
});

const count = await db.loop.count();
if (count === 0) {
  await db.loop.create({
    data: {
      userId: SELF,
      title: "Remote Backend",
      keywords: "backend engineer, node",
      location: "",
      remoteOnly: true,
      minScore: 60,
    },
  });
  console.log("seeded profile + sample loop");
} else {
  console.log("seeded profile (loops already exist)");
}
process.exit(0);

// Account management from the command line.
//
//   npm run account:list
//   npm run account:create -- you@example.com "Your Name"
//   npm run account:password -- you@example.com
//
// Exists for two situations a browser cannot cover: claiming the data that
// was here before accounts existed (that account is created locked, with an
// impossible password hash), and getting back in when there is no mail server
// configured to send a reset link.
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { prisma } from "../src/lib/db";
import { hashPassword, passwordFault, emailFault, normaliseEmail, UNUSABLE } from "../src/lib/password";

const [cmd, emailArg, nameArg] = process.argv.slice(2);

/** Read a password without printing it. */
async function askPassword(prompt: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  // Replace the echo so the password does not end up in the terminal
  // scrollback, or in a screen recording.
  const write = (rl as unknown as { output: { write: (s: string) => void } }).output.write.bind(
    (rl as unknown as { output: NodeJS.WriteStream }).output,
  );
  let silent = false;
  (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
    if (!silent || s.includes(prompt)) write(s);
  };
  const p = rl.question(prompt);
  silent = true;
  const answer = await p;
  silent = false;
  write("\n");
  rl.close();
  return answer;
}

async function setPassword(email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true } });
  if (!user) { console.error(`No account for ${email}`); process.exit(1); }

  const first = await askPassword("New password: ");
  const again = await askPassword("Again: ");
  if (first !== again) { console.error("Those did not match."); process.exit(1); }

  const bad = passwordFault(first, email);
  if (bad) { console.error(bad); process.exit(1); }

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(first), failedLogins: 0, lockedUntil: null },
  });
  // Any session that existed under the old password is now void.
  await prisma.session.deleteMany({ where: { userId: user.id } });
  console.log(`Password set for ${user.email}. Sign in at /login.`);
}

switch (cmd) {
  case "list": {
    const users = await prisma.user.findMany({
      select: { email: true, name: true, createdAt: true, passwordHash: true, _count: { select: { matches: true, loops: true } } },
      orderBy: { createdAt: "asc" },
    });
    if (!users.length) { console.log("No accounts yet."); break; }
    for (const u of users) {
      const locked = u.passwordHash === UNUSABLE ? "  [no password set — run account:password]" : "";
      console.log(`${u.email.padEnd(32)} ${(u.name || "—").padEnd(20)} ${u.createdAt.toISOString().slice(0, 10)}  loops=${u._count.loops} matches=${u._count.matches}${locked}`);
    }
    break;
  }

  case "create": {
    const email = normaliseEmail(emailArg ?? "");
    const bad = emailFault(email);
    if (bad) { console.error(bad); process.exit(1); }
    if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
      console.error(`${email} already has an account.`); process.exit(1);
    }
    const first = await askPassword("Password: ");
    const again = await askPassword("Again: ");
    if (first !== again) { console.error("Those did not match."); process.exit(1); }
    const weak = passwordFault(first, email);
    if (weak) { console.error(weak); process.exit(1); }

    const name = (nameArg ?? "").trim();
    await prisma.user.create({
      data: {
        email, name,
        passwordHash: await hashPassword(first),
        profile: { create: { fullName: name, email } },
      },
    });
    console.log(`Created ${email}. Sign in at /login.`);
    break;
  }

  case "password": {
    const email = normaliseEmail(emailArg ?? "");
    if (!email) { console.error("Which account? npm run account:password -- you@example.com"); process.exit(1); }
    await setPassword(email);
    break;
  }

  default:
    console.log("Usage:\n  npm run account:list\n  npm run account:create -- <email> [name]\n  npm run account:password -- <email>");
}

process.exit(0);

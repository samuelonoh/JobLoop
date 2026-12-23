import nodemailer from "nodemailer";

// Outbound email via your own SMTP (set SMTP_* in .env). Never auto-sends —
// only when you click Send on an outreach draft.
export function mailerConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
}

export type MailFile = { filename: string; bytes: Uint8Array };

export async function sendEmail(
  to: string,
  subject: string,
  text: string,
  files: MailFile[] = [],
): Promise<void> {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user) throw new Error("SMTP not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS)");
  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: { user, pass },
  });
  await transport.sendMail({
    from: process.env.SMTP_FROM || user,
    to, subject, text,
    attachments: files.map((f) => ({ filename: f.filename, content: Buffer.from(f.bytes) })),
  });
}

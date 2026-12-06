import nodemailer from "nodemailer";
import { EmailStatus } from "@/generated/prisma/client";
import { getEnv } from "@/env";
import { withDbContext } from "@/lib/db/context";

const BLOCKED_DEMO_DOMAINS = new Set(["example.com", "example.org", "example.net", "localhost"]);
const BLOCKED_DEMO_TLDS = [".example", ".test", ".invalid", ".localhost"];

/**
 * Returns true for seeded demo addresses (@example.com) and RFC 2606/6761
 * reserved domains so SMTP never sends real emails to fake/demo recipients.
 */
export function isDemoOrReservedEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const atIdx = normalized.lastIndexOf("@");
  if (atIdx === -1) return true;
  const domain = normalized.slice(atIdx + 1);
  if (!domain) return true;
  if (BLOCKED_DEMO_DOMAINS.has(domain)) return true;
  return BLOCKED_DEMO_TLDS.some((tld) => domain.endsWith(tld));
}

export async function processPendingEmails(): Promise<number> {
  const env = getEnv();

  const pending = await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
    return tx.emailOutbox.findMany({
      where: { status: EmailStatus.PENDING, attempts: { lt: 5 } },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
  });

  if (pending.length === 0) return 0;

  let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;
  if (env.MAIL_MODE === "smtp") {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }

  let processed = 0;
  for (const item of pending) {
    if (isDemoOrReservedEmail(item.toEmail)) {
      await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
        await tx.emailOutbox.update({
          where: { id: item.id },
          data: {
            status: EmailStatus.SENT,
            sentAt: new Date(),
            attempts: { increment: 1 },
            lastError: "Skipped: demo/reserved email address",
          },
        });
      });
      continue;
    }

    try {
      if (transporter) {
        await transporter.sendMail({
          from: env.SMTP_FROM,
          to: item.toEmail,
          subject: item.subject,
          html: item.htmlBody,
          text: item.textBody,
        });
      }

      await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
        await tx.emailOutbox.update({
          where: { id: item.id },
          data: {
            status: EmailStatus.SENT,
            sentAt: new Date(),
            attempts: { increment: 1 },
            lastError: null,
          },
        });
      });
      processed += 1;
    } catch (err) {
      await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
        await tx.emailOutbox.update({
          where: { id: item.id },
          data: {
            status: item.attempts + 1 >= 5 ? EmailStatus.FAILED : EmailStatus.PENDING,
            attempts: { increment: 1 },
            lastError: err instanceof Error ? err.message : "Unknown mail error",
          },
        });
      });
    }
  }

  return processed;
}

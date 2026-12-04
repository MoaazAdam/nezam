import type PgBoss from "pg-boss";
import { ExportFormat, JobStatus } from "@/generated/prisma/client";
import { withDbContext } from "@/lib/db/context";
import { processPendingEmails } from "@/lib/mail/mailer";
import { processPdfExportJob } from "@/modules/exports/exports.service";
import { runAlertSweep } from "@/modules/notifications/alerts.service";

export const WORKER_QUEUES = ["alert-sweep", "email-outbox", "pdf-export"] as const;
export type WorkerQueueName = (typeof WORKER_QUEUES)[number];

export interface PdfExportJobPayload {
  exportJobId: string;
}

export async function handleAlertSweep(): Promise<{
  alertsCreated: number;
  offersExpired: number;
}> {
  const res = await runAlertSweep();
  console.log("[worker] alert-sweep:", res);
  return res;
}

export async function handleEmailOutbox(): Promise<number> {
  const count = await processPendingEmails();
  if (count > 0) {
    console.log(`[worker] email-outbox sent ${count} emails`);
  }
  return count;
}

export async function handlePdfExport(payload: PdfExportJobPayload): Promise<boolean> {
  if (!payload?.exportJobId) {
    throw new Error("Missing exportJobId in pdf-export job payload.");
  }
  const processed = await processPdfExportJob(payload.exportJobId);
  if (processed) {
    console.log(`[worker] pdf-export completed: ${payload.exportJobId}`);
  }
  return processed;
}

/**
 * Scan DB for any PENDING PDF export jobs (e.g. queued by Vercel web app)
 * and enqueue them into pg-boss with singletonKey so duplicates are ignored.
 */
export async function enqueuePendingPdfExports(
  boss: Pick<PgBoss, "send">
): Promise<number> {
  const pending = await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
    return tx.exportJob.findMany({
      where: { status: JobStatus.PENDING, format: ExportFormat.PDF },
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
  });

  let enqueued = 0;
  for (const job of pending) {
    const id = await boss.send(
      "pdf-export",
      { exportJobId: job.id },
      { singletonKey: `pdf-export:${job.id}` }
    );
    if (id) enqueued += 1;
  }
  return enqueued;
}

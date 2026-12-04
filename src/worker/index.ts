import "dotenv/config";
import PgBoss from "pg-boss";
import { getEnv } from "@/env";
import { disconnectDbClients } from "@/lib/db/context";
import { runEncryptedBackup } from "../../scripts/backup";
import {
  enqueuePendingPdfExports,
  handleAlertSweep,
  handleEmailOutbox,
  handlePdfExport,
  PdfExportJobPayload,
  WORKER_QUEUES,
} from "./handlers";

async function main() {
  const env = getEnv();
  if (!env.DATABASE_URL_WORKER) {
    throw new Error("DATABASE_URL_WORKER is required for worker.");
  }

  const boss = new PgBoss(env.DATABASE_URL_WORKER);

  boss.on("error", (err: Error) => {
    console.error("[worker] pg-boss error:", err);
  });

  await boss.start();

  const queues = [...WORKER_QUEUES, "db-backup"] as const;
  for (const q of queues) {
    await boss.createQueue(q);
  }

  await boss.work("alert-sweep", async () => {
    await handleAlertSweep();
  });

  await boss.work("email-outbox", async () => {
    await handleEmailOutbox();
  });

  await boss.work<PdfExportJobPayload>("pdf-export", async (jobs) => {
    for (const job of jobs) {
      await handlePdfExport(job.data);
    }
  });

  await boss.work("db-backup", async () => {
    const res = await runEncryptedBackup();
    console.log("[worker] db-backup completed:", res.filePath);
  });

  // Schedule recurring jobs
  await boss.schedule("alert-sweep", "0 * * * *");
  await boss.schedule("email-outbox", "* * * * *");
  await boss.schedule("db-backup", env.BACKUP_CRON);

  // Periodically pick up any PENDING PDF export jobs queued by the web app
  const exportPollTimer = setInterval(() => {
    enqueuePendingPdfExports(boss).catch((err) => {
      console.error("[worker] failed to enqueue pending PDF exports:", err);
    });
  }, 5_000);

  // Catch up missed runs immediately on startup (BR-24)
  await boss.send("alert-sweep", {});
  await boss.send("email-outbox", {});
  await enqueuePendingPdfExports(boss);

  const shutdown = async () => {
    clearInterval(exportPollTimer);
    await boss.stop();
    await disconnectDbClients();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[worker] fatal:", err);
  process.exit(1);
});

import "dotenv/config";
import PgBoss from "pg-boss";
import { getEnv } from "@/env";
import { disconnectDbClients } from "@/lib/db/context";
import {
  enqueuePendingPdfExports,
  handleAlertSweep,
  handleEmailOutbox,
  handlePdfExport,
  PdfExportJobPayload,
  WORKER_QUEUES,
  WorkerQueueName,
} from "./handlers";

export interface RunOnceOptions {
  budgetMs?: number;
  now?: Date;
}

export interface RunOnceResult {
  processed: Record<WorkerQueueName, number>;
  failed: number;
  budgetReached: boolean;
}

export async function runWorkerOnce(options: RunOnceOptions = {}): Promise<RunOnceResult> {
  const env = getEnv();
  if (!env.DATABASE_URL_WORKER) {
    throw new Error("DATABASE_URL_WORKER is required for worker:once.");
  }

  const budgetMs = options.budgetMs ?? 4 * 60 * 1000;
  const startedAt = Date.now();
  const now = options.now ?? new Date();
  const hourBucket = now.toISOString().slice(0, 13);

  const boss = new PgBoss(env.DATABASE_URL_WORKER);
  boss.on("error", (err: Error) => {
    console.error("[worker:once] pg-boss error:", err);
  });

  await boss.start();

  const processed: Record<WorkerQueueName, number> = {
    "alert-sweep": 0,
    "email-outbox": 0,
    "pdf-export": 0,
  };
  let failed = 0;
  let budgetReached = false;

  try {
    for (const q of WORKER_QUEUES) {
      await boss.createQueue(q);
    }

    // Enqueue periodic & pending DB jobs idempotently using singleton keys
    await boss.send("alert-sweep", {}, {
      singletonKey: `alert-sweep:${hourBucket}`,
      singletonSeconds: 3600,
    });
    await enqueuePendingPdfExports(boss);
    await boss.send("email-outbox", {}, { singletonKey: "email-outbox" });

    // Drain queues in order until empty or time budget is reached
    const order: WorkerQueueName[] = ["alert-sweep", "pdf-export", "email-outbox"];

    while (true) {
      if (Date.now() - startedAt >= budgetMs) {
        budgetReached = true;
        console.warn("[worker:once] Time budget reached, stopping gracefully.");
        break;
      }

      let didWork = false;

      for (const queue of order) {
        if (Date.now() - startedAt >= budgetMs) {
          budgetReached = true;
          break;
        }

        const jobs = await boss.fetch<Record<string, unknown>>(queue, { batchSize: 10 });
        if (jobs.length === 0) continue;

        didWork = true;
        for (const job of jobs) {
          try {
            if (queue === "alert-sweep") {
              const res = await handleAlertSweep();
              if (res.alertsCreated > 0) {
                await boss.send("email-outbox", {}, { singletonKey: "email-outbox" });
              }
            } else if (queue === "email-outbox") {
              await handleEmailOutbox();
            } else if (queue === "pdf-export") {
              await handlePdfExport(job.data as unknown as PdfExportJobPayload);
            }
            await boss.complete(queue, job.id);
            processed[queue] += 1;
          } catch (err) {
            failed += 1;
            const message = err instanceof Error ? err.message : "Unknown worker job error";
            console.error(`[worker:once] job failed (${queue}/${job.id}):`, err);
            await boss.fail(queue, job.id, { message }).catch(() => {});
          }
        }
      }

      if (budgetReached || !didWork) {
        break;
      }
    }
  } finally {
    await boss.stop({ graceful: true, timeout: 15_000 }).catch((err) => {
      console.error("[worker:once] error stopping pg-boss:", err);
    });
    await disconnectDbClients();
  }

  return { processed, failed, budgetReached };
}

const isCliEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("run-once.ts");

if (isCliEntry) {
  runWorkerOnce()
    .then((res) => {
      console.log("[worker:once] finished:", res);
      if (res.failed > 0) {
        process.exit(1);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error("[worker:once] fatal:", err);
      process.exit(1);
    });
}

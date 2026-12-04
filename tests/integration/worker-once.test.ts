import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { runWorkerOnce } from "@/worker/run-once";

process.env.DATABASE_URL_APP = process.env.TEST_DATABASE_URL_APP ?? process.env.DATABASE_URL_APP;
process.env.DATABASE_URL_WORKER = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

let ownerClient: PrismaClient;

describe("Scheduled worker:once runner", () => {
  beforeAll(async () => {
    ownerClient = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });
    await ownerClient.$executeRawUnsafe(`DELETE FROM pgboss.job WHERE name IN ('alert-sweep', 'email-outbox', 'pdf-export')`).catch(() => {});
  });

  afterAll(async () => {
    await ownerClient.$disconnect();
  });

  it("drains queues once and deduplicates alert-sweep within the same hour", async () => {
    const fixedNow = new Date("2026-12-04T10:15:00.000Z");

    const first = await runWorkerOnce({ now: fixedNow });
    expect(first.failed).toBe(0);
    expect(first.budgetReached).toBe(false);
    expect(first.processed["alert-sweep"]).toBe(1);

    // Second run in the same hour bucket should skip alert-sweep via singletonKey
    const second = await runWorkerOnce({ now: fixedNow });
    expect(second.failed).toBe(0);
    expect(second.budgetReached).toBe(false);
    expect(second.processed["alert-sweep"]).toBe(0);
  });

  it("stops gracefully when time budget is reached", async () => {
    const res = await runWorkerOnce({
      now: new Date("2026-12-04T11:15:00.000Z"),
      budgetMs: 0,
    });
    expect(res.failed).toBe(0);
    expect(res.budgetReached).toBe(true);
  });
});

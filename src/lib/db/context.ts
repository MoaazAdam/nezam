import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import type { Prisma } from "@/generated/prisma/client";

export type DbRole = "app" | "worker" | "owner";

export interface DbContext {
  userId?: string;
  isAdmin?: boolean;
  clientId?: string | null;
  contractIds?: string[];
  systemJob?: boolean;
  role?: DbRole;
}

export type DbTransaction = Prisma.TransactionClient;

const globalForPrisma = globalThis as unknown as {
  __nezamAppClient?: PrismaClient;
  __nezamWorkerClient?: PrismaClient;
  __nezamOwnerClient?: PrismaClient;
};

function createClient(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

function getClientForRole(role: DbRole): PrismaClient {
  if (role === "worker") {
    if (!globalForPrisma.__nezamWorkerClient) {
      const url = process.env.DATABASE_URL_WORKER ?? process.env.DATABASE_URL;
      if (!url) throw new Error("DATABASE_URL_WORKER is not configured.");
      globalForPrisma.__nezamWorkerClient = createClient(url);
    }
    return globalForPrisma.__nezamWorkerClient;
  }

  if (role === "owner") {
    if (!globalForPrisma.__nezamOwnerClient) {
      const url = process.env.DATABASE_URL;
      if (!url) throw new Error("DATABASE_URL is not configured.");
      globalForPrisma.__nezamOwnerClient = createClient(url);
    }
    return globalForPrisma.__nezamOwnerClient;
  }

  if (!globalForPrisma.__nezamAppClient) {
    const url = process.env.DATABASE_URL_APP ?? process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL_APP is not configured.");
    globalForPrisma.__nezamAppClient = createClient(url);
  }
  return globalForPrisma.__nezamAppClient;
}

/**
 * Execute database work inside a transaction with transaction-local PostgreSQL RLS context.
 * All application and worker queries MUST go through this helper.
 */
export async function withDbContext<T>(
  ctx: DbContext,
  fn: (tx: DbTransaction) => Promise<T>
): Promise<T> {
  const client = getClientForRole(ctx.role ?? "app");
  const userId = ctx.userId ?? "";
  const isAdmin = ctx.isAdmin ? "true" : "false";
  const clientId = ctx.clientId ?? "";
  const contractIds = (ctx.contractIds ?? []).join(",");
  const systemJob = ctx.systemJob ? "true" : "false";

  return client.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.user_id', ${userId}, true),
        set_config('app.is_admin', ${isAdmin}, true),
        set_config('app.client_id', ${clientId}, true),
        set_config('app.contract_ids', ${contractIds}, true),
        set_config('app.system_job', ${systemJob}, true)
    `;
    return fn(tx);
  });
}

/**
 * Disconnect cached Prisma clients (used in test teardown and graceful worker shutdown).
 */
export async function disconnectDbClients(): Promise<void> {
  await Promise.all([
    globalForPrisma.__nezamAppClient?.$disconnect(),
    globalForPrisma.__nezamWorkerClient?.$disconnect(),
    globalForPrisma.__nezamOwnerClient?.$disconnect(),
  ]);
  globalForPrisma.__nezamAppClient = undefined;
  globalForPrisma.__nezamWorkerClient = undefined;
  globalForPrisma.__nezamOwnerClient = undefined;
}

import { Prisma } from "@/generated/prisma/client";
import type { DbTransaction } from "@/lib/db/context";

const REDACTED_KEYS = new Set([
  "password",
  "passwordhash",
  "secret",
  "backupcodes",
  "token",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "nationalid",
  "nationalidencrypted",
  "nationalidhmac",
  "bankdetails",
  "bankdetailsencrypted",
  "iban",
]);

export function redactSensitiveData(input: unknown): Prisma.InputJsonValue | undefined {
  if (input === undefined || input === null) return undefined;
  if (Array.isArray(input)) {
    return input.map((item) => redactSensitiveData(item) ?? null) as Prisma.InputJsonValue;
  }
  if (typeof input === "object") {
    const out: Record<string, Prisma.InputJsonValue | null> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = "[REDACTED]";
      } else if (v instanceof Date) {
        out[k] = v.toISOString();
      } else if (v instanceof Prisma.Decimal) {
        out[k] = v.toString();
      } else if (typeof v === "bigint") {
        out[k] = v.toString();
      } else if (v === undefined) {
        continue;
      } else if (v === null) {
        out[k] = null;
      } else if (typeof v === "object") {
        out[k] = redactSensitiveData(v) ?? null;
      } else {
        out[k] = v as Prisma.InputJsonValue;
      }
    }
    return out;
  }
  return input as Prisma.InputJsonValue;
}

export interface AuditParams {
  actorId?: string | null;
  contractId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  before?: unknown;
  after?: unknown;
}

export async function recordAudit(tx: DbTransaction, params: AuditParams): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: params.actorId ?? null,
      contractId: params.contractId ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      ipAddress: params.ipAddress ?? null,
      before: redactSensitiveData(params.before),
      after: redactSensitiveData(params.after),
    },
  });
}

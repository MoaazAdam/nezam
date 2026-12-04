import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DeductionRuleType, MfaStatus, RoleType, UserStatus } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { createClient } from "@/modules/clients/clients.service";
import { activateContract, addOrVersionClause, createContract } from "@/modules/contracts/contracts.service";
import { runAlertSweep } from "@/modules/notifications/alerts.service";

process.env.DATABASE_URL_APP = process.env.TEST_DATABASE_URL_APP ?? process.env.DATABASE_URL_APP;
process.env.DATABASE_URL_WORKER = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

let ownerClient: PrismaClient;
const adminId = "60000000-0000-4000-8000-000000000001";

const adminCtx: AuthenticatedContext = {
  sessionId: "s-alert-admin",
  userId: adminId,
  email: "admin-alert@example.com",
  name: "Admin Alert",
  nameAr: null,
  locale: "ar",
  twoFactorEnabled: true,
  mfaStatus: MfaStatus.VERIFIED,
  roles: [RoleType.ADMIN],
  contractIds: [],
  clientId: null,
  isAdmin: true,
  ipAddress: "127.0.0.1",
};

describe("Phase 7: BR-24 Idempotent alert sweep", () => {
  beforeAll(async () => {
    ownerClient = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });
    await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true), set_config('app.system_job', 'true', true)`;
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE alert_dispatches, email_outbox, notifications, contract_clauses, contracts, clients, user_roles, users CASCADE
      `);
      await tx.user.create({
        data: { id: adminId, name: "Admin Alert", email: "admin-alert@example.com", status: UserStatus.ACTIVE, emailVerified: true },
      });
      await tx.userRole.create({ data: { userId: adminId, role: RoleType.ADMIN } });
    });

    const { client } = await createClient(adminCtx, {
      nameEn: "Alert Client",
      nameAr: "عميل التنبيهات",
      registrationNumber: "REG-AL-1",
      taxNumber: "TAX-AL-1",
    });

    const in20Days = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    const contract = await createContract(adminCtx, {
      clientId: client.id,
      number: "CTR-AL-1",
      titleEn: "Expiring Soon",
      titleAr: "عقد قريب الانتهاء",
      startDate: today,
      endDate: in20Days,
      value: "50000.00",
    });
    await addOrVersionClause(adminCtx, contract.id, {
      code: "CL-AL",
      titleEn: "SLA",
      titleAr: "بند",
      descriptionEn: "Desc",
      descriptionAr: "وصف",
      effectiveFrom: today,
      targetMetric: "SLA",
      targetValue: "100",
      unitOfMeasure: "%",
      deductionRuleType: DeductionRuleType.FIXED,
      deductionAmount: "100.00",
    });
    await activateContract(adminCtx, contract.id, contract.version);
  });

  afterAll(async () => {
    await ownerClient?.$disconnect();
  });

  it("BR-24: creates alerts once and does not duplicate on repeated sweeps", async () => {
    const first = await runAlertSweep();
    expect(first.alertsCreated).toBeGreaterThan(0);

    const second = await runAlertSweep();
    expect(second.alertsCreated).toBe(0);
  });
});

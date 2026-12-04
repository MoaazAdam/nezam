import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DeductionRuleType,
  InvoiceStatus,
  MfaStatus,
  PaymentMethod,
  RoleType,
  TaskPriority,
  TaskStatus,
  TaskType,
  UnitReadiness,
  UserStatus,
} from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { createClient } from "@/modules/clients/clients.service";
import { activateContract, addOrVersionClause, createContract } from "@/modules/contracts/contracts.service";
import { createUnit, createUnitGroup } from "@/modules/assets/assets.service";
import { createTask, transitionTask } from "@/modules/tasks/tasks.service";
import { approveViolation, createViolation } from "@/modules/compliance/compliance.service";
import {
  createDraftInvoice,
  issueCreditNote,
  issueInvoice,
  recordPayment,
  reversePayment,
} from "@/modules/billing/billing.service";

process.env.DATABASE_URL_APP = process.env.TEST_DATABASE_URL_APP ?? process.env.DATABASE_URL_APP;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

let ownerClient: PrismaClient;
const adminId = "50000000-0000-4000-8000-000000000001";

const adminCtx: AuthenticatedContext = {
  sessionId: "s-bill-admin",
  userId: adminId,
  email: "admin-bill@example.com",
  name: "Admin Bill",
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

describe("Phase 6: Tasks, Compliance & Billing (BR-11, BR-18, BR-19, BR-20, BR-21, BR-22)", () => {
  let contractId: string;
  let clauseId: string;
  let unitId: string;

  beforeAll(async () => {
    ownerClient = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });
    await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true), set_config('app.system_job', 'true', true)`;
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE
          audit_logs, idempotency_records, payments, credit_notes, deduction_applications,
          invoice_lines, invoices, number_sequences, violation_comments, violations,
          clause_measurements, task_events, tasks, units, unit_groups,
          contract_clauses, contracts, clients, user_roles, users
        CASCADE
      `);
      await tx.user.create({
        data: { id: adminId, name: "Admin Bill", email: "admin-bill@example.com", status: UserStatus.ACTIVE, emailVerified: true },
      });
      await tx.userRole.create({ data: { userId: adminId, role: RoleType.ADMIN } });
    });

    const { client } = await createClient(adminCtx, {
      nameEn: "Billing Client",
      nameAr: "عميل الفوترة",
      registrationNumber: "REG-B1",
      taxNumber: "TAX-B1",
    });
    const contract = await createContract(adminCtx, {
      clientId: client.id,
      number: "CTR-B1",
      titleEn: "Billing Contract",
      titleAr: "عقد الفوترة",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      value: "120000.00",
    });
    const clause = await addOrVersionClause(adminCtx, contract.id, {
      code: "CL-B1",
      titleEn: "Safety SLA",
      titleAr: "بند السلامة",
      descriptionEn: "SLA",
      descriptionAr: "وصف",
      effectiveFrom: "2026-01-01",
      targetMetric: "Safety",
      targetValue: "100",
      unitOfMeasure: "%",
      deductionRuleType: DeductionRuleType.FIXED,
      deductionAmount: "1500.00",
    });
    await activateContract(adminCtx, contract.id, contract.version);
    contractId = contract.id;
    clauseId = clause.id;

    const grp = await createUnitGroup(adminCtx, {
      contractId,
      code: "GRP-B1",
      nameEn: "Building B",
      nameAr: "مبنى ب",
    });
    const unit = await createUnit(adminCtx, { unitGroupId: grp.id, code: "B-1", unitType: "1BR" });
    unitId = unit.id;
  });

  afterAll(async () => {
    await ownerClient?.$disconnect();
  });

  it("BR-11: critical safety task marks unit NOT_READY until task is VERIFIED", async () => {
    const task = await createTask(adminCtx, {
      contractId,
      unitId,
      type: TaskType.SAFETY,
      priority: TaskPriority.CRITICAL,
      titleEn: "Gas leak",
      titleAr: "تسرب غاز",
      description: "Critical leak",
      assigneeId: adminId,
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
    });

    const unitNotReady = await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true)`;
      return tx.unit.findUniqueOrThrow({ where: { id: unitId } });
    });
    expect(unitNotReady.readiness).toBe(UnitReadiness.NOT_READY);

    await transitionTask(adminCtx, task.id, { toStatus: TaskStatus.IN_PROGRESS });
    await transitionTask(adminCtx, task.id, { toStatus: TaskStatus.COMPLETED });
    await transitionTask(adminCtx, task.id, { toStatus: TaskStatus.VERIFIED });

    const unitReady = await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true)`;
      return tx.unit.findUniqueOrThrow({ where: { id: unitId } });
    });
    expect(unitReady.readiness).toBe(UnitReadiness.READY);
  });

  it("BR-18, BR-19, BR-20, BR-21, BR-22: enforces approved-only deductions, carry-forward, sequential numbering, payment limits, and credit-note release", async () => {
    // Draft violation cannot be deducted (BR-22)
    const violation = await createViolation(adminCtx, {
      contractId,
      clauseId,
      occurredOn: "2026-01-15",
      descriptionEn: "Safety breach",
      descriptionAr: "مخالفة سلامة",
    });

    await expect(
      createDraftInvoice(adminCtx, {
        contractId,
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        lines: [{ descriptionEn: "Jan Fee", descriptionAr: "رسوم يناير", quantity: "1", unitPrice: "1000.00" }],
        violationIds: [violation.id],
      })
    ).rejects.toThrow(/BR-22/);

    // Approve violation (1500.00 EGP) -> Invoice 1 has subtotal 1000.00, so 1000.00 applied and 500.00 carries forward!
    await approveViolation(adminCtx, violation.id);

    const inv1 = await createDraftInvoice(adminCtx, {
      contractId,
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      lines: [{ descriptionEn: "Jan Fee", descriptionAr: "رسوم يناير", quantity: "1", unitPrice: "1000.00" }],
      violationIds: [violation.id],
    });
    expect(inv1.number).toBeNull();
    expect(inv1.deductionsTotal.toString()).toBe("1000");
    expect(inv1.taxableAmount.toString()).toBe("0");
    expect(inv1.totalAmount.toString()).toBe("0");

    // Invoice 2 (Feb) receives the carried-forward 500.00 deduction!
    const inv2 = await createDraftInvoice(adminCtx, {
      contractId,
      periodStart: "2026-02-01",
      periodEnd: "2026-02-28",
      lines: [{ descriptionEn: "Feb Fee", descriptionAr: "رسوم فبراير", quantity: "1", unitPrice: "2000.00" }],
      violationIds: [violation.id],
    });
    expect(inv2.deductionsTotal.toString()).toBe("500");
    expect(inv2.taxableAmount.toString()).toBe("1500");
    // VAT 14% of 1500 = 210 -> Total = 1710
    expect(inv2.vatAmount.toString()).toBe("210");
    expect(inv2.totalAmount.toString()).toBe("1710");

    // BR-18: Sequential gapless numbering at issue
    const issued2 = await issueInvoice(adminCtx, inv2.id);
    expect(issued2.number).toMatch(/^INV-\d{4}-00001$/);
    expect(issued2.status).toBe(InvoiceStatus.ISSUED);

    // BR-20: Payment cannot exceed outstanding balance (1710)
    await expect(
      recordPayment(adminCtx, inv2.id, {
        amount: "2000.00",
        paidDate: "2026-03-01",
        method: PaymentMethod.BANK_TRANSFER,
      })
    ).rejects.toThrow(/BR-20/);

    const pmt = await recordPayment(adminCtx, inv2.id, {
      amount: "1000.00",
      paidDate: "2026-03-01",
      method: PaymentMethod.BANK_TRANSFER,
      reference: "TX-1",
    });

    // Reversal recorded without deletion
    await reversePayment(adminCtx, pmt.id, "Bounced cheque");

    // BR-19 & BR-21: Full credit note releases 500.00 deduction back to violation
    await issueCreditNote(adminCtx, inv2.id, {
      amount: "1710.00",
      reason: "Full cancellation",
      isFullCredit: true,
    });

    const vAfter = await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true)`;
      return tx.violation.findUniqueOrThrow({ where: { id: violation.id } });
    });
    expect(vAfter.appliedAmount.toString()).toBe("1000"); // 500 released!
  });
});

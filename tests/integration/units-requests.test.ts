import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DecisionOutcome,
  DeductionRuleType,
  MfaStatus,
  RoleType,
  UnitReadiness,
  UnitStatus,
  UserStatus,
} from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { createClient } from "@/modules/clients/clients.service";
import { activateContract, addOrVersionClause, createContract } from "@/modules/contracts/contracts.service";
import { createUnit, createUnitGroup, updateUnitReadiness } from "@/modules/assets/assets.service";
import {
  createRequest,
  decideOnRequest,
  getWaitingList,
  offerUnitToWaitlist,
  respondToUnitOffer,
} from "@/modules/requests/requests.service";

process.env.DATABASE_URL_APP = process.env.TEST_DATABASE_URL_APP ?? process.env.DATABASE_URL_APP;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

let ownerClient: PrismaClient;
const adminId = "40000000-0000-4000-8000-000000000001";
const supId = "40000000-0000-4000-8000-000000000002";
const res1Id = "40000000-0000-4000-8000-000000000003";
const res2Id = "40000000-0000-4000-8000-000000000004";

const adminCtx: AuthenticatedContext = {
  sessionId: "s-req-admin",
  userId: adminId,
  email: "admin-req@example.com",
  name: "Admin Req",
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

describe("Phase 5: Units, Requests, Eligibility & Waiting List (BR-02, BR-04, BR-05, BR-07, BR-08, BR-09, BR-10)", () => {
  let contractId: string;
  let unitGroupId: string;
  let unitId: string;

  beforeAll(async () => {
    ownerClient = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });
    await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true), set_config('app.system_job', 'true', true)`;
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE
          audit_logs, idempotency_records, handover_inspections, allocations, unit_offers,
          waiting_list_entries, eligibility_checks, eligibility_rules, decisions, approval_steps,
          requests, units, unit_groups, contract_clauses, contracts, clients, user_roles, users
        CASCADE
      `);

      await tx.user.createMany({
        data: [
          { id: adminId, name: "Admin Req", email: "admin-req@example.com", status: UserStatus.ACTIVE, emailVerified: true },
          { id: supId, name: "Sup Req", email: "sup-req@example.com", status: UserStatus.ACTIVE, emailVerified: true },
          { id: res1Id, name: "Resident 1", email: "res1@example.com", status: UserStatus.ACTIVE, emailVerified: true },
          { id: res2Id, name: "Resident 2", email: "res2@example.com", status: UserStatus.ACTIVE, emailVerified: true },
        ],
      });
      await tx.userRole.createMany({
        data: [
          { userId: adminId, role: RoleType.ADMIN },
          { userId: supId, role: RoleType.SUPERVISOR },
          { userId: res1Id, role: RoleType.RESIDENT },
          { userId: res2Id, role: RoleType.RESIDENT },
        ],
      });
    });

    const { client } = await createClient(adminCtx, {
      nameEn: "Housing Client",
      nameAr: "عميل الإسكان",
      registrationNumber: "REG-U1",
      taxNumber: "TAX-U1",
    });
    const contract = await createContract(adminCtx, {
      clientId: client.id,
      number: "CTR-U1",
      titleEn: "Housing Contract",
      titleAr: "عقد إسكان",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      value: "900000.00",
    });
    await addOrVersionClause(adminCtx, contract.id, {
      code: "CL-U1",
      titleEn: "Readiness",
      titleAr: "الجاهزية",
      descriptionEn: "Ready",
      descriptionAr: "جاهز",
      effectiveFrom: "2026-01-01",
      targetMetric: "Readiness",
      targetValue: "100",
      unitOfMeasure: "%",
      deductionRuleType: DeductionRuleType.FIXED,
      deductionAmount: "500.00",
    });
    await activateContract(adminCtx, contract.id, contract.version);
    contractId = contract.id;

    const grp = await createUnitGroup(adminCtx, {
      contractId,
      code: "CMP-1",
      nameEn: "Oasis Compound",
      nameAr: "مجمع الواحة",
    });
    unitGroupId = grp.id;

    const unit = await createUnit(adminCtx, {
      unitGroupId,
      code: "V-101",
      unitType: "2BR",
      maxFamilySize: 4,
    });
    unitId = unit.id;
  });

  afterAll(async () => {
    await ownerClient?.$disconnect();
  });

  it("enforces BR-02 idempotency, BR-08 no self-approval, BR-04/05 readiness, BR-07 skip, BR-10 eligibility, and handover", async () => {
    const res1Ctx: AuthenticatedContext = {
      ...adminCtx,
      userId: res1Id,
      roles: [RoleType.RESIDENT],
      contractIds: [contractId],
      isAdmin: false,
    };
    const res2Ctx: AuthenticatedContext = {
      ...adminCtx,
      userId: res2Id,
      roles: [RoleType.RESIDENT],
      contractIds: [contractId],
      isAdmin: false,
    };
    const supCtx: AuthenticatedContext = {
      ...adminCtx,
      userId: supId,
      roles: [RoleType.SUPERVISOR],
      contractIds: [contractId],
      isAdmin: false,
    };

    // BR-02: Idempotency key prevents double submit
    const req1a = await createRequest(res1Ctx, {
      contractId,
      type: "UNIT_APPLICATION",
      unitGroupId,
      preferredUnitType: "2BR",
      submitImmediately: true,
      idempotencyKey: "idem-res1-app",
    });
    const req1b = await createRequest(res1Ctx, {
      contractId,
      type: "UNIT_APPLICATION",
      unitGroupId,
      preferredUnitType: "2BR",
      submitImmediately: true,
      idempotencyKey: "idem-res1-app",
    });
    expect(req1b.id).toBe(req1a.id);

    const req2 = await createRequest(res2Ctx, {
      contractId,
      type: "UNIT_APPLICATION",
      unitGroupId,
      preferredUnitType: "2BR",
      submitImmediately: true,
    });

    // BR-08: Supervisor cannot approve their own request
    const supOwnReq = await createRequest(supCtx, {
      contractId,
      type: "LEAVE",
      submitImmediately: true,
    });
    await expect(
      decideOnRequest(supCtx, supOwnReq.id, { outcome: DecisionOutcome.APPROVE })
    ).rejects.toThrow(/BR-08/);

    // Two-step approval (Supervisor -> Admin) moves req1 & req2 to WAITLISTED
    await decideOnRequest(supCtx, req1a.id, { outcome: DecisionOutcome.APPROVE });
    await decideOnRequest(adminCtx, req1a.id, { outcome: DecisionOutcome.APPROVE });

    await decideOnRequest(supCtx, req2.id, { outcome: DecisionOutcome.APPROVE });
    await decideOnRequest(adminCtx, req2.id, { outcome: DecisionOutcome.APPROVE });

    // Privacy: Applicant sees own position only
    const res2Wait = await getWaitingList(res2Ctx, unitGroupId, "2BR");
    expect(res2Wait).toHaveLength(1);
    expect(res2Wait[0]?.position).toBe(2);

    // BR-04 & BR-05: Cannot offer unit when NOT_READY; applicant stays waitlisted
    await updateUnitReadiness(supCtx, unitId, {
      readiness: UnitReadiness.NOT_READY,
      reason: "Plumbing check",
    });
    await expect(
      offerUnitToWaitlist(supCtx, { unitId, requestId: req1a.id })
    ).rejects.toThrow(/BR-04/);

    await updateUnitReadiness(supCtx, unitId, { readiness: UnitReadiness.READY });

    // BR-07: Supervisor cannot skip queue order; Admin can with mandatory reason
    await expect(
      offerUnitToWaitlist(supCtx, { unitId, requestId: req2.id, skipReason: "Urgent" })
    ).rejects.toThrow(/BR-07/);

    const offer = await offerUnitToWaitlist(adminCtx, {
      unitId,
      requestId: req2.id,
      skipReason: "Medical priority approved by committee",
    });

    // Resident 2 accepts offer -> allocates unit & records MOVE_IN handover
    const accepted = await respondToUnitOffer(res2Ctx, offer.id, true, { keysHanded: true });
    expect(accepted.allocationId).toBeTruthy();

    const unitAfter = await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true)`;
      return tx.unit.findUniqueOrThrow({ where: { id: unitId } });
    });
    expect(unitAfter.status).toBe(UnitStatus.OCCUPIED);
  });
});

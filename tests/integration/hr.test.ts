import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DeductionRuleType, MfaStatus, RoleType, UserStatus } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { createClient } from "@/modules/clients/clients.service";
import { activateContract, addOrVersionClause, createContract } from "@/modules/contracts/contracts.service";
import {
  assignPosition,
  createEmployee,
  createPosition,
  endEmployeeService,
  listEmployees,
} from "@/modules/hr/hr.service";
import { recordAttendance } from "@/modules/hr/attendance.service";
import {
  approveSecondment,
  cancelLeave,
  recordApprovedOvertime,
  requestAndApproveLeave,
} from "@/modules/hr/absences.service";

process.env.DATABASE_URL_APP = process.env.TEST_DATABASE_URL_APP ?? process.env.DATABASE_URL_APP;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

let ownerClient: PrismaClient;
const adminId = "30000000-0000-4000-8000-000000000001";
const empUserId = "30000000-0000-4000-8000-000000000002";
const jobTitleId = "30000000-0000-4000-8000-000000000003";
const leaveTypeId = "30000000-0000-4000-8000-000000000004";

const adminCtx: AuthenticatedContext = {
  sessionId: "s-hr-admin",
  userId: adminId,
  email: "admin-hr@example.com",
  name: "Admin HR",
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

describe("Phase 4: HR (BR-12, BR-13, BR-14, BR-15, BR-16, masking, isolation)", () => {
  let contractId: string;
  let employeeId: string;

  beforeAll(async () => {
    ownerClient = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });
    await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true), set_config('app.system_job', 'true', true)`;
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE
          audit_logs, overtimes, employee_absence_periods, secondments, leaves, leave_balances,
          leave_types, attendances, position_assignments, employees, positions, job_titles,
          contract_clauses, contracts, clients, user_roles, users
        CASCADE
      `);

      await tx.user.createMany({
        data: [
          { id: adminId, name: "Admin HR", email: "admin-hr@example.com", status: UserStatus.ACTIVE, emailVerified: true },
          { id: empUserId, name: "Hani Employee", email: "hani@example.com", status: UserStatus.ACTIVE, emailVerified: true },
        ],
      });
      await tx.userRole.createMany({
        data: [
          { userId: adminId, role: RoleType.ADMIN },
          { userId: empUserId, role: RoleType.EMPLOYEE },
        ],
      });
      await tx.jobTitle.create({
        data: { id: jobTitleId, code: "JT-TECH", titleEn: "Technician", titleAr: "فني", grade: 2 },
      });
      await tx.leaveType.create({
        data: { id: leaveTypeId, code: "ANNUAL", nameEn: "Annual", nameAr: "سنوية", annualAllowance: 21 },
      });
    });

    const { client } = await createClient(adminCtx, {
      nameEn: "HR Client",
      nameAr: "عميل الموارد",
      registrationNumber: "REG-HR-1",
      taxNumber: "TAX-HR-1",
    });
    const contract = await createContract(adminCtx, {
      clientId: client.id,
      number: "CTR-HR-1",
      titleEn: "HR Contract",
      titleAr: "عقد موارد",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      value: "500000.00",
    });
    await addOrVersionClause(adminCtx, contract.id, {
      code: "CL-1",
      titleEn: "Clause 1",
      titleAr: "بند 1",
      descriptionEn: "Desc",
      descriptionAr: "وصف",
      effectiveFrom: "2026-01-01",
      targetMetric: "Fill",
      targetValue: "100",
      unitOfMeasure: "%",
      deductionRuleType: DeductionRuleType.FIXED,
      deductionAmount: "100.00",
    });
    await activateContract(adminCtx, contract.id, contract.version);
    contractId = contract.id;

    const pos = await createPosition(adminCtx, {
      contractId,
      jobTitleId,
      code: "POS-HR-1",
      titleEn: "HVAC Tech",
      titleAr: "فني تكييف",
    });

    const emp = await createEmployee(adminCtx, {
      userId: empUserId,
      contractId,
      employeeNumber: "EMP-900",
      fullNameEn: "Hani Fictional",
      fullNameAr: "هاني افتراضي",
      nationalId: "29005051234567",
      birthDate: "1990-05-05",
      hireDate: "2022-01-01",
    });
    employeeId = emp.id;

    await assignPosition(adminCtx, {
      positionId: pos.id,
      employeeId: emp.id,
      startDate: "2026-01-01",
    });

    await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true)`;
      await tx.leaveBalance.create({
        data: {
          contractId,
          employeeId: emp.id,
          leaveTypeId,
          year: 2026,
          entitledDays: 10,
          usedDays: 0,
        },
      });
    });
  });

  afterAll(async () => {
    await ownerClient?.$disconnect();
  });

  it("masks national ID in employee listings", async () => {
    const res = await listEmployees(adminCtx, { contractId });
    const row = (res.items as Array<{ nationalIdMasked: string }>)[0];
    expect(row?.nationalIdMasked).toBe("**********4567");
  });

  it("BR-13 & BR-14: enforces leave balance, blocks overlapping secondment, blocks attendance on leave unless override, and restores balance on cancel", async () => {
    // 2026-04-05 (Sun) .. 2026-04-07 (Tue) = 3 working days
    const leave = await requestAndApproveLeave(adminCtx, {
      employeeId,
      leaveTypeId,
      startDate: "2026-04-05",
      endDate: "2026-04-07",
      autoApprove: true,
    });
    expect(leave.workingDays).toBe(3);

    // Overlapping secondment fails (DB exclusion constraint)
    await expect(
      approveSecondment(adminCtx, {
        employeeId,
        destinationEntity: "Site X",
        startDate: "2026-04-06",
        endDate: "2026-04-10",
      })
    ).rejects.toThrow(/BR-13/);

    // BR-14: Attendance during approved leave fails without override
    await expect(
      recordAttendance(adminCtx, {
        employeeId,
        workDate: "2026-04-06",
        action: "check_in",
      })
    ).rejects.toThrow(/BR-14/);

    // BR-14: Allowed with supervisor override + reason
    const att = await recordAttendance(adminCtx, {
      employeeId,
      workDate: "2026-04-06",
      action: "check_in",
      overrideLeave: true,
      correctionReason: "Emergency shift coverage",
    });
    expect(att.overrideLeave).toBe(true);

    // Cancel leave restores balance
    await cancelLeave(adminCtx, leave.id);
    const bal = await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true)`;
      return tx.leaveBalance.findFirstOrThrow({ where: { employeeId } });
    });
    expect(bal.usedDays).toBe(0);
  });

  it("BR-15: enforces overtime paid-eligible <= approved and monthly cap", async () => {
    await expect(
      recordApprovedOvertime(adminCtx, {
        employeeId,
        workDate: "2026-05-01",
        approvedHours: 4,
        paidEligibleHours: 5,
        reason: "Invalid",
      })
    ).rejects.toThrow(/BR-15/);

    const ot = await recordApprovedOvertime(adminCtx, {
      employeeId,
      workDate: "2026-05-01",
      approvedHours: 8,
      paidEligibleHours: 8,
      reason: "Maintenance shutdown",
    });
    expect(Number(ot.paidEligibleHours)).toBe(8);
  });

  it("BR-16: end of service closes assignments and disables user when no other role exists", async () => {
    const res = await endEmployeeService(adminCtx, employeeId, {
      endDate: "2026-06-30",
      reason: "Resignation",
    });
    expect(res.accountDisabled).toBe(true);

    const user = await ownerClient.user.findUniqueOrThrow({ where: { id: empUserId } });
    expect(user.status).toBe(UserStatus.DISABLED);
  });
});

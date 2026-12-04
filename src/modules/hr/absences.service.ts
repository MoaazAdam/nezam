import {
  AbsenceSourceType,
  ApprovalStatus,
  AssignmentStatus,
  RequestStatus,
  RequestType,
  RoleType,
} from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess, assertContractScope, hasRole } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";

/**
 * BR-13: Calculate working leave days excluding configured weekend days (default Fri=5, Sat=6)
 * and company holidays.
 */
export function calculateWorkingLeaveDays(
  startDate: Date,
  endDate: Date,
  weekendDays: number[] = [5, 6],
  holidayIsoDates: Set<string> = new Set()
): number {
  if (endDate < startDate) {
    throw new AppError("VALIDATION_ERROR", "Leave endDate cannot be before startDate.");
  }

  let count = 0;
  const cursor = new Date(
    Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate())
  );
  const endUtc = Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate());

  while (cursor.getTime() <= endUtc) {
    const dayOfWeek = cursor.getUTCDay();
    const iso = cursor.toISOString().slice(0, 10);
    if (!weekendDays.includes(dayOfWeek) && !holidayIsoDates.has(iso)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

export async function requestAndApproveLeave(
  actor: AuthenticatedContext,
  input: {
    employeeId: string;
    leaveTypeId: string;
    startDate: string;
    endDate: string;
    reason?: string;
    autoApprove?: boolean;
  }
) {
  assertAreaAccess(actor, "hr", "write");

  const startDate = new Date(input.startDate);
  const endDate = new Date(input.endDate);
  const year = startDate.getUTCFullYear();

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const emp = await tx.employee.findFirst({
        where: { id: input.employeeId, archivedAt: null },
      });
      if (!emp) throw new AppError("NOT_FOUND", "Employee not found.");
      assertContractScope(actor, emp.contractId);

      const holidays = await tx.holiday.findMany({
        where: { date: { gte: startDate, lte: endDate } },
      });
      const holidaySet = new Set(holidays.map((h) => h.date.toISOString().slice(0, 10)));
      const workingDays = calculateWorkingLeaveDays(startDate, endDate, [5, 6], holidaySet);

      if (workingDays <= 0) {
        throw new AppError("VALIDATION_ERROR", "Leave range contains zero working days.");
      }

      const balance = await tx.leaveBalance.findUnique({
        where: {
          employeeId_leaveTypeId_year: {
            employeeId: emp.id,
            leaveTypeId: input.leaveTypeId,
            year,
          },
        },
      });

      const remaining = (balance?.entitledDays ?? 0) - (balance?.usedDays ?? 0);
      if (remaining < workingDays) {
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          "BR-13: Requested leave days exceed available balance."
        );
      }

      const leave = await tx.leave.create({
        data: {
          contractId: emp.contractId,
          employeeId: emp.id,
          leaveTypeId: input.leaveTypeId,
          startDate,
          endDate,
          workingDays,
          status: input.autoApprove ? ApprovalStatus.APPROVED : ApprovalStatus.PENDING,
          reason: input.reason ?? null,
        },
      });

      if (input.autoApprove) {
        if (!actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR)) {
          throw new AppError("NOT_FOUND", "Not authorized to approve.");
        }
        try {
          await tx.employeeAbsencePeriod.create({
            data: {
              contractId: emp.contractId,
              employeeId: emp.id,
              sourceType: AbsenceSourceType.LEAVE,
              sourceId: leave.id,
              startDate,
              endDate,
            },
          });
        } catch {
          throw new AppError(
            "BUSINESS_RULE_VIOLATION",
            "BR-13: Leave overlaps an existing approved leave or secondment."
          );
        }

        await tx.leaveBalance.update({
          where: { id: balance!.id },
          data: { usedDays: { increment: workingDays } },
        });
      }

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: emp.contractId,
        action: input.autoApprove ? "LEAVE_APPROVED" : "LEAVE_REQUESTED",
        entityType: "Leave",
        entityId: leave.id,
        ipAddress: actor.ipAddress,
        after: { workingDays, status: leave.status },
      });

      return leave;
    }
  );
}

export async function cancelLeave(actor: AuthenticatedContext, leaveId: string) {
  assertAreaAccess(actor, "hr", "write");

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const leave = await tx.leave.findUnique({ where: { id: leaveId } });
      if (!leave) throw new AppError("NOT_FOUND", "Leave not found.");
      assertContractScope(actor, leave.contractId);

      if (leave.status === ApprovalStatus.CANCELLED) {
        return leave;
      }

      const wasApproved = leave.status === ApprovalStatus.APPROVED;
      const updated = await tx.leave.update({
        where: { id: leave.id },
        data: { status: ApprovalStatus.CANCELLED, version: { increment: 1 } },
      });

      if (wasApproved) {
        await tx.employeeAbsencePeriod.deleteMany({
          where: { sourceType: AbsenceSourceType.LEAVE, sourceId: leave.id },
        });
        await tx.leaveBalance.update({
          where: {
            employeeId_leaveTypeId_year: {
              employeeId: leave.employeeId,
              leaveTypeId: leave.leaveTypeId,
              year: leave.startDate.getUTCFullYear(),
            },
          },
          data: { usedDays: { decrement: leave.workingDays } },
        });
      }

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: leave.contractId,
        action: "LEAVE_CANCELLED",
        entityType: "Leave",
        entityId: leave.id,
        ipAddress: actor.ipAddress,
        before: { status: leave.status },
        after: { status: ApprovalStatus.CANCELLED, restoredDays: wasApproved ? leave.workingDays : 0 },
      });

      return updated;
    }
  );
}

export async function approveSecondment(
  actor: AuthenticatedContext,
  input: {
    employeeId: string;
    destinationEntity: string;
    startDate: string;
    endDate: string;
    reason?: string;
  }
) {
  assertAreaAccess(actor, "hr", "write");
  if (!actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR)) {
    throw new AppError("NOT_FOUND", "Resource not found.");
  }

  const startDate = new Date(input.startDate);
  const endDate = new Date(input.endDate);

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const emp = await tx.employee.findFirst({
        where: { id: input.employeeId, archivedAt: null },
      });
      if (!emp) throw new AppError("NOT_FOUND", "Employee not found.");
      assertContractScope(actor, emp.contractId);

      const sec = await tx.secondment.create({
        data: {
          contractId: emp.contractId,
          employeeId: emp.id,
          destinationEntity: input.destinationEntity,
          startDate,
          endDate,
          status: ApprovalStatus.APPROVED,
          reason: input.reason ?? null,
        },
      });

      try {
        await tx.employeeAbsencePeriod.create({
          data: {
            contractId: emp.contractId,
            employeeId: emp.id,
            sourceType: AbsenceSourceType.SECONDMENT,
            sourceId: sec.id,
            startDate,
            endDate,
          },
        });
      } catch {
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          "BR-13: Secondment overlaps an existing approved leave or secondment."
        );
      }

      return sec;
    }
  );
}

/**
 * BR-15: Overtime paid-eligible hours cannot exceed approved hours or the monthly cap.
 */
export async function recordApprovedOvertime(
  actor: AuthenticatedContext,
  input: {
    employeeId: string;
    workDate: string;
    approvedHours: number;
    paidEligibleHours: number;
    reason: string;
    monthlyCapHours?: number;
  }
) {
  assertAreaAccess(actor, "hr", "write");
  if (!actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR)) {
    throw new AppError("NOT_FOUND", "Resource not found.");
  }

  if (input.paidEligibleHours > input.approvedHours) {
    throw new AppError(
      "BUSINESS_RULE_VIOLATION",
      "BR-15: Paid-eligible hours cannot exceed approved hours."
    );
  }

  const workDate = new Date(input.workDate);
  const monthStart = new Date(Date.UTC(workDate.getUTCFullYear(), workDate.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(workDate.getUTCFullYear(), workDate.getUTCMonth() + 1, 0));
  const cap = input.monthlyCapHours ?? 40;

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const emp = await tx.employee.findFirst({
        where: { id: input.employeeId, archivedAt: null },
      });
      if (!emp) throw new AppError("NOT_FOUND", "Employee not found.");
      assertContractScope(actor, emp.contractId);

      const existing = await tx.overtime.aggregate({
        where: {
          employeeId: emp.id,
          status: ApprovalStatus.APPROVED,
          workDate: { gte: monthStart, lte: monthEnd },
        },
        _sum: { paidEligibleHours: true },
      });

      const currentMonthlyPaid = Number(existing._sum.paidEligibleHours ?? 0);
      if (currentMonthlyPaid + input.paidEligibleHours > cap) {
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          `BR-15: Monthly paid overtime cap (${cap}h) exceeded.`
        );
      }

      return tx.overtime.create({
        data: {
          contractId: emp.contractId,
          employeeId: emp.id,
          workDate,
          approvedHours: input.approvedHours.toFixed(2),
          paidEligibleHours: input.paidEligibleHours.toFixed(2),
          status: ApprovalStatus.APPROVED,
          reason: input.reason,
        },
      });
    }
  );
}

/**
 * BR-12: Transfer creates a vacating case (default 90-day grace) if employee holds a unit.
 */
export async function executeEmployeeTransfer(
  actor: AuthenticatedContext,
  input: {
    employeeId: string;
    toContractId: string;
    effectiveDate: string;
    reason: string;
    vacatingGraceDays?: number;
  }
) {
  assertAreaAccess(actor, "hr", "write");
  if (!actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR)) {
    throw new AppError("NOT_FOUND", "Resource not found.");
  }

  const effectiveDate = new Date(input.effectiveDate);
  const graceDays = input.vacatingGraceDays ?? 90;

  return withDbContext(
    { userId: actor.userId, isAdmin: true, contractIds: actor.contractIds },
    async (tx) => {
      const emp = await tx.employee.findFirst({
        where: { id: input.employeeId, archivedAt: null },
      });
      if (!emp) throw new AppError("NOT_FOUND", "Employee not found.");

      const transfer = await tx.transfer.create({
        data: {
          contractId: emp.contractId,
          toContractId: input.toContractId,
          employeeId: emp.id,
          effectiveDate,
          status: ApprovalStatus.APPROVED,
          reason: input.reason,
        },
      });

      await tx.positionAssignment.updateMany({
        where: { employeeId: emp.id, status: AssignmentStatus.ACTIVE },
        data: { status: AssignmentStatus.ENDED, endDate: effectiveDate },
      });

      await tx.employee.update({
        where: { id: emp.id },
        data: { contractId: input.toContractId, version: { increment: 1 } },
      });

      const activeAlloc = await tx.allocation.findFirst({
        where: { residentUserId: emp.userId, status: "ACTIVE" },
      });
      if (activeAlloc) {
        const dueDate = new Date(effectiveDate.getTime() + graceDays * 86_400_000);
        await tx.allocation.update({
          where: { id: activeAlloc.id },
          data: { vacatingDueDate: dueDate, vacatingReason: `Transfer: ${input.reason}` },
        });
        await tx.request.create({
          data: {
            contractId: activeAlloc.contractId,
            requesterId: emp.userId,
            type: RequestType.VACATING,
            status: RequestStatus.SUBMITTED,
            submittedAt: new Date(),
            payload: {
              allocationId: activeAlloc.id,
              reason: `Transfer: ${input.reason}`,
              gracePeriodDays: graceDays,
              dueDate: dueDate.toISOString().slice(0, 10),
            },
          },
        });
      }

      return transfer;
    }
  );
}

import { AbsenceSourceType, AttendanceSource, RoleType } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess, assertContractScope, hasRole } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";

/**
 * BR-14: No attendance during approved leave without supervisor override and reason.
 */
export async function recordAttendance(
  actor: AuthenticatedContext,
  input: {
    employeeId: string;
    workDate: string;
    action: "check_in" | "check_out" | "correct";
    timestamp?: string;
    correctionReason?: string;
    overrideLeave?: boolean;
  }
) {
  assertAreaAccess(actor, "hr", "write");

  const workDate = new Date(input.workDate);
  const now = input.timestamp ? new Date(input.timestamp) : new Date();
  const isSupervisorOrAdmin = actor.isAdmin || hasRole(actor, RoleType.SUPERVISOR);

  if (input.action === "correct" && (!input.correctionReason || input.correctionReason.trim().length < 3)) {
    throw new AppError("VALIDATION_ERROR", "Attendance corrections require a reason.");
  }

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const emp = await tx.employee.findFirst({
        where: { id: input.employeeId, archivedAt: null },
      });
      if (!emp) throw new AppError("NOT_FOUND", "Employee not found.");

      if (!isSupervisorOrAdmin && emp.userId !== actor.userId) {
        throw new AppError("NOT_FOUND", "Employee not found.");
      }
      assertContractScope(actor, emp.contractId);

      // Check approved leave overlap on workDate
      const onLeave = await tx.employeeAbsencePeriod.findFirst({
        where: {
          employeeId: emp.id,
          sourceType: AbsenceSourceType.LEAVE,
          startDate: { lte: workDate },
          endDate: { gte: workDate },
        },
      });

      if (onLeave) {
        if (!isSupervisorOrAdmin || !input.overrideLeave || !input.correctionReason?.trim()) {
          throw new AppError(
            "BUSINESS_RULE_VIOLATION",
            "BR-14: Cannot record attendance during approved leave without supervisor override and reason."
          );
        }
      }

      const existing = await tx.attendance.findUnique({
        where: { employeeId_workDate: { employeeId: emp.id, workDate } },
      });

      const source = isSupervisorOrAdmin && emp.userId !== actor.userId
        ? AttendanceSource.SUPERVISOR
        : AttendanceSource.PORTAL;

      const record = existing
        ? await tx.attendance.update({
            where: { id: existing.id },
            data: {
              ...(input.action === "check_in" ? { checkInAt: now } : {}),
              ...(input.action === "check_out" ? { checkOutAt: now } : {}),
              ...(input.action === "correct" ? { checkInAt: now } : {}),
              source,
              correctionReason: input.correctionReason ?? existing.correctionReason,
              overrideLeave: Boolean(input.overrideLeave),
              recordedById: actor.userId,
              version: { increment: 1 },
            },
          })
        : await tx.attendance.create({
            data: {
              contractId: emp.contractId,
              employeeId: emp.id,
              workDate,
              checkInAt: input.action === "check_out" ? null : now,
              checkOutAt: input.action === "check_out" ? now : null,
              source,
              correctionReason: input.correctionReason ?? null,
              overrideLeave: Boolean(input.overrideLeave),
              recordedById: actor.userId,
            },
          });

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: emp.contractId,
        action: "ATTENDANCE_RECORDED",
        entityType: "Attendance",
        entityId: record.id,
        ipAddress: actor.ipAddress,
        after: { workDate: input.workDate, action: input.action, overrideLeave: Boolean(input.overrideLeave) },
      });

      return record;
    }
  );
}

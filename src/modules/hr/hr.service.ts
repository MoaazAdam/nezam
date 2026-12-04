import {
  AssignmentStatus,
  RequestStatus,
  RequestType,
  RoleType,
  TaskStatus,
  UserStatus,
} from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess, assertContractScope, hasRole } from "@/lib/auth/policy";
import { computeBlindIndex, decryptField, encryptField, maskSensitiveValue } from "@/lib/crypto/fields";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";
import { assertContractOperational } from "@/modules/contracts/contracts.service";

export async function listPositions(
  actor: AuthenticatedContext,
  params: { contractId?: string; page?: number; pageSize?: number }
) {
  assertAreaAccess(actor, "hr", "read");
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const where = {
        archivedAt: null,
        ...(params.contractId ? { contractId: params.contractId } : {}),
      };

      const items = await tx.position.findMany({
        where,
        include: {
          jobTitle: true,
          assignments: {
            where: { status: AssignmentStatus.ACTIVE },
            include: {
              employee: {
                select: { id: true, fullNameEn: true, fullNameAr: true, employeeNumber: true },
              },
            },
          },
        },
        orderBy: { code: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const total = await tx.position.count({ where });

      return { items, total, page, pageSize };
    }
  );
}

export async function createPosition(
  actor: AuthenticatedContext,
  input: {
    contractId: string;
    jobTitleId: string;
    code: string;
    titleEn: string;
    titleAr: string;
  }
) {
  assertAreaAccess(actor, "hr", "write");
  assertContractScope(actor, input.contractId);

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      await assertContractOperational(tx, input.contractId);
      const pos = await tx.position.create({
        data: {
          contractId: input.contractId,
          jobTitleId: input.jobTitleId,
          code: input.code.trim(),
          titleEn: input.titleEn.trim(),
          titleAr: input.titleAr.trim(),
        },
      });
      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: input.contractId,
        action: "POSITION_CREATED",
        entityType: "Position",
        entityId: pos.id,
        ipAddress: actor.ipAddress,
        after: pos,
      });
      return pos;
    }
  );
}

export async function assignPosition(
  actor: AuthenticatedContext,
  input: {
    positionId: string;
    employeeId: string;
    startDate: string;
    isPrimary?: boolean;
  }
) {
  assertAreaAccess(actor, "hr", "write");

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const pos = await tx.position.findFirst({
        where: { id: input.positionId, archivedAt: null },
      });
      if (!pos) throw new AppError("NOT_FOUND", "Position not found.");
      await assertContractOperational(tx, pos.contractId);

      const emp = await tx.employee.findFirst({
        where: { id: input.employeeId, contractId: pos.contractId, archivedAt: null },
      });
      if (!emp) throw new AppError("NOT_FOUND", "Employee not found in this contract.");

      try {
        const assignment = await tx.positionAssignment.create({
          data: {
            contractId: pos.contractId,
            positionId: pos.id,
            employeeId: emp.id,
            isPrimary: input.isPrimary ?? true,
            status: AssignmentStatus.ACTIVE,
            startDate: new Date(input.startDate),
          },
        });

        await recordAudit(tx, {
          actorId: actor.userId,
          contractId: pos.contractId,
          action: "POSITION_ASSIGNED",
          entityType: "PositionAssignment",
          entityId: assignment.id,
          ipAddress: actor.ipAddress,
          after: assignment,
        });

        return assignment;
      } catch {
        throw new AppError(
          "CONFLICT",
          "Position is already occupied or employee already has an active primary position."
        );
      }
    }
  );
}

export async function listEmployees(
  actor: AuthenticatedContext,
  params: { contractId?: string; search?: string; page?: number; pageSize?: number }
) {
  assertAreaAccess(actor, "hr", "read");

  // Client role sees position names and holders only (Section 8)
  if (hasRole(actor, RoleType.CLIENT) && !actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR)) {
    return listPositions(actor, { contractId: params.contractId, page: params.page, pageSize: params.pageSize });
  }

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
  const search = params.search?.trim();
  const ownOnly = !actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR);

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const where = {
        archivedAt: null,
        ...(ownOnly ? { userId: actor.userId } : {}),
        ...(params.contractId ? { contractId: params.contractId } : {}),
        ...(search
          ? {
              OR: [
                { employeeNumber: { contains: search, mode: "insensitive" as const } },
                { fullNameEn: { contains: search, mode: "insensitive" as const } },
                { fullNameAr: { contains: search, mode: "insensitive" as const } },
              ],
            }
          : {}),
      };

      const rows = await tx.employee.findMany({
        where,
        include: {
          assignments: {
            where: { status: AssignmentStatus.ACTIVE },
            include: { position: { select: { code: true, titleEn: true, titleAr: true } } },
          },
        },
        orderBy: { employeeNumber: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const total = await tx.employee.count({ where });

      const items = rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        contractId: r.contractId,
        employeeNumber: r.employeeNumber,
        fullNameEn: r.fullNameEn,
        fullNameAr: r.fullNameAr,
        nationalIdMasked: maskSensitiveValue(decryptField(r.nationalIdEncrypted)),
        birthDate: r.birthDate,
        hireDate: r.hireDate,
        expectedRetirementDate: r.expectedRetirementDate,
        familySize: r.familySize,
        serviceEndDate: r.serviceEndDate,
        assignments: r.assignments,
        version: r.version,
      }));

      return { items, total, page, pageSize };
    }
  );
}

export async function createEmployee(
  actor: AuthenticatedContext,
  input: {
    userId: string;
    contractId: string;
    employeeNumber: string;
    fullNameEn: string;
    fullNameAr: string;
    nationalId: string;
    bankDetails?: string | null;
    birthDate: string;
    hireDate: string;
    familySize?: number;
    retirementAge?: number;
  }
) {
  assertAreaAccess(actor, "hr", "write");
  assertContractScope(actor, input.contractId);

  const retirementAge = input.retirementAge ?? 60;
  const birth = new Date(input.birthDate);
  const expectedRetirementDate = new Date(
    Date.UTC(birth.getUTCFullYear() + retirementAge, birth.getUTCMonth(), birth.getUTCDate())
  );

  const nationalIdHmac = computeBlindIndex(input.nationalId);

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      await assertContractOperational(tx, input.contractId);

      const dup = await tx.employee.findFirst({
        where: {
          OR: [{ employeeNumber: input.employeeNumber.trim() }, { nationalIdHmac }],
        },
      });
      if (dup) {
        throw new AppError(
          "DUPLICATE_RECORD",
          "BR-01: Employee number or national ID already exists."
        );
      }

      const created = await tx.employee.create({
        data: {
          userId: input.userId,
          contractId: input.contractId,
          employeeNumber: input.employeeNumber.trim(),
          fullNameEn: input.fullNameEn.trim(),
          fullNameAr: input.fullNameAr.trim(),
          nationalIdEncrypted: encryptField(input.nationalId.trim()),
          nationalIdHmac,
          bankDetailsEncrypted: input.bankDetails ? encryptField(input.bankDetails.trim()) : null,
          birthDate: birth,
          hireDate: new Date(input.hireDate),
          expectedRetirementDate,
          familySize: input.familySize ?? 1,
        },
      });

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: input.contractId,
        action: "EMPLOYEE_CREATED",
        entityType: "Employee",
        entityId: created.id,
        ipAddress: actor.ipAddress,
        after: {
          id: created.id,
          employeeNumber: created.employeeNumber,
          fullNameEn: created.fullNameEn,
        },
      });

      return created;
    }
  );
}

/**
 * BR-16 & BR-12: Ending an employee's service closes assignments, vacates positions,
 * reassigns open tasks, creates a 90-day vacating case if holding a unit, and disables access
 * if no other role remains.
 */
export async function endEmployeeService(
  actor: AuthenticatedContext,
  employeeId: string,
  input: {
    endDate: string;
    reason: string;
    reassignTasksToUserId?: string | null;
    vacatingGraceDays?: number;
  }
) {
  assertAreaAccess(actor, "hr", "write");
  if (!actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR)) {
    throw new AppError("NOT_FOUND", "Employee not found.");
  }

  const endDate = new Date(input.endDate);
  const graceDays = input.vacatingGraceDays ?? 90;

  return withDbContext(
    { userId: actor.userId, isAdmin: true, contractIds: actor.contractIds },
    async (tx) => {
      const emp = await tx.employee.findFirst({
        where: { id: employeeId, archivedAt: null },
        include: { user: { include: { roles: true } } },
      });
      if (!emp) throw new AppError("NOT_FOUND", "Employee not found.");
      assertContractScope(actor, emp.contractId);

      // 1. Mark employee service ended
      await tx.employee.update({
        where: { id: emp.id },
        data: {
          serviceEndDate: endDate,
          serviceEndReason: input.reason,
          version: { increment: 1 },
        },
      });

      // 2. Close active position assignments (vacates position)
      await tx.positionAssignment.updateMany({
        where: { employeeId: emp.id, status: AssignmentStatus.ACTIVE },
        data: { status: AssignmentStatus.ENDED, endDate },
      });

      // 3. Reassign or unassign open tasks
      const openStatuses = [TaskStatus.NEW, TaskStatus.ASSIGNED, TaskStatus.IN_PROGRESS, TaskStatus.ON_HOLD, TaskStatus.REOPENED];
      await tx.task.updateMany({
        where: { assigneeId: emp.userId, status: { in: openStatuses } },
        data: {
          assigneeId: input.reassignTasksToUserId ?? null,
          status: input.reassignTasksToUserId ? TaskStatus.ASSIGNED : TaskStatus.NEW,
        },
      });

      // 4. BR-12: If holding an active unit allocation, create a vacating case with grace period (never auto-evict)
      const activeAlloc = await tx.allocation.findFirst({
        where: { residentUserId: emp.userId, status: "ACTIVE" },
      });
      if (activeAlloc) {
        const dueDate = new Date(endDate.getTime() + graceDays * 86_400_000);
        await tx.allocation.update({
          where: { id: activeAlloc.id },
          data: {
            vacatingDueDate: dueDate,
            vacatingReason: `End of service: ${input.reason}`,
          },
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
              reason: input.reason,
              gracePeriodDays: graceDays,
              dueDate: dueDate.toISOString().slice(0, 10),
            },
          },
        });
      }

      // 5. Disable access if no other active role besides EMPLOYEE remains
      const otherRoles = emp.user.roles.filter((r) => r.role !== RoleType.EMPLOYEE);
      if (otherRoles.length === 0) {
        await tx.user.update({
          where: { id: emp.userId },
          data: { status: UserStatus.DISABLED },
        });
        await tx.session.deleteMany({ where: { userId: emp.userId } });
      }

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: emp.contractId,
        action: "EMPLOYEE_SERVICE_ENDED",
        entityType: "Employee",
        entityId: emp.id,
        ipAddress: actor.ipAddress,
        after: {
          endDate: input.endDate,
          reason: input.reason,
          accountDisabled: otherRoles.length === 0,
        },
      });

      return { employeeId: emp.id, accountDisabled: otherRoles.length === 0 };
    }
  );
}

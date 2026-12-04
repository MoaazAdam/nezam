import {
  RoleType,
  TaskPriority,
  TaskStatus,
  TaskType,
  UnitReadiness,
} from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess, assertContractScope, hasRole } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";

const TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  NEW: [TaskStatus.ASSIGNED, TaskStatus.CANCELLED],
  ASSIGNED: [TaskStatus.IN_PROGRESS, TaskStatus.ON_HOLD, TaskStatus.CANCELLED],
  IN_PROGRESS: [TaskStatus.COMPLETED, TaskStatus.ON_HOLD, TaskStatus.CANCELLED],
  ON_HOLD: [TaskStatus.IN_PROGRESS, TaskStatus.ASSIGNED, TaskStatus.CANCELLED],
  COMPLETED: [TaskStatus.VERIFIED, TaskStatus.REOPENED],
  REOPENED: [TaskStatus.ASSIGNED, TaskStatus.IN_PROGRESS, TaskStatus.CANCELLED],
  VERIFIED: [],
  CANCELLED: [],
};

export async function createTask(
  actor: AuthenticatedContext,
  input: {
    contractId: string;
    unitId?: string | null;
    type: TaskType;
    priority?: TaskPriority;
    titleEn: string;
    titleAr: string;
    description: string;
    assigneeId?: string | null;
    dueAt: string;
    recurrenceDays?: number | null;
  }
) {
  assertAreaAccess(actor, "tasks", "write");
  assertContractScope(actor, input.contractId);

  const priority = input.priority ?? TaskPriority.MEDIUM;
  const initialStatus = input.assigneeId ? TaskStatus.ASSIGNED : TaskStatus.NEW;

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const task = await tx.task.create({
        data: {
          contractId: input.contractId,
          unitId: input.unitId ?? null,
          type: input.type,
          priority,
          status: initialStatus,
          titleEn: input.titleEn.trim(),
          titleAr: input.titleAr.trim(),
          description: input.description,
          assigneeId: input.assigneeId ?? null,
          reportedById: actor.userId,
          dueAt: new Date(input.dueAt),
          recurrenceDays: input.recurrenceDays ?? null,
        },
      });

      await tx.taskEvent.create({
        data: {
          contractId: input.contractId,
          taskId: task.id,
          actorId: actor.userId,
          eventType: "CREATED",
          comment: input.description,
        },
      });

      // BR-11: Critical safety task marks unit Not Ready until verified
      if (
        task.unitId &&
        task.type === TaskType.SAFETY &&
        task.priority === TaskPriority.CRITICAL
      ) {
        await tx.unit.update({
          where: { id: task.unitId },
          data: {
            readiness: UnitReadiness.NOT_READY,
            readinessReason: `BR-11: Critical safety task (${task.titleEn})`,
            version: { increment: 1 },
          },
        });
      }

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: input.contractId,
        action: "TASK_CREATED",
        entityType: "Task",
        entityId: task.id,
        ipAddress: actor.ipAddress,
        after: { type: task.type, priority: task.priority, status: task.status },
      });

      return task;
    }
  );
}

export async function transitionTask(
  actor: AuthenticatedContext,
  taskId: string,
  input: {
    toStatus: TaskStatus;
    assigneeId?: string | null;
    comment?: string;
  }
) {
  assertAreaAccess(actor, "tasks", "write");

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const task = await tx.task.findFirst({ where: { id: taskId, archivedAt: null } });
      if (!task) throw new AppError("NOT_FOUND", "Task not found.");
      assertContractScope(actor, task.contractId);

      if (!TASK_TRANSITIONS[task.status].includes(input.toStatus)) {
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          `Invalid task transition from ${task.status} to ${input.toStatus}.`
        );
      }

      if (
        input.toStatus === TaskStatus.VERIFIED &&
        !actor.isAdmin &&
        !hasRole(actor, RoleType.SUPERVISOR)
      ) {
        throw new AppError("NOT_FOUND", "Only Supervisors or Admin can verify tasks.");
      }

      const now = new Date();
      const updated = await tx.task.update({
        where: { id: task.id },
        data: {
          status: input.toStatus,
          ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
          ...(input.toStatus === TaskStatus.COMPLETED ? { completedAt: now } : {}),
          ...(input.toStatus === TaskStatus.VERIFIED
            ? { verifiedAt: now, verifiedById: actor.userId }
            : {}),
          version: { increment: 1 },
        },
      });

      await tx.taskEvent.create({
        data: {
          contractId: task.contractId,
          taskId: task.id,
          actorId: actor.userId,
          eventType: `STATUS_${input.toStatus}`,
          comment: input.comment ?? null,
        },
      });

      // BR-11: Return unit to READY only after critical safety task is VERIFIED
      if (
        input.toStatus === TaskStatus.VERIFIED &&
        task.unitId &&
        task.type === TaskType.SAFETY &&
        task.priority === TaskPriority.CRITICAL
      ) {
        const remainingCritical = await tx.task.count({
          where: {
            unitId: task.unitId,
            type: TaskType.SAFETY,
            priority: TaskPriority.CRITICAL,
            status: { notIn: [TaskStatus.VERIFIED, TaskStatus.CANCELLED] },
          },
        });
        if (remainingCritical === 0) {
          await tx.unit.update({
            where: { id: task.unitId },
            data: {
              readiness: UnitReadiness.READY,
              readinessReason: null,
              version: { increment: 1 },
            },
          });
        }
      }

      return updated;
    }
  );
}

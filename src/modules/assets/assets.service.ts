import {
  AllocationStatus,
  HandoverType,
  Prisma,
  UnitReadiness,
  UnitStatus,
} from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess, assertContractScope } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";
import { assertContractOperational } from "@/modules/contracts/contracts.service";

export async function listUnits(
  actor: AuthenticatedContext,
  params: { contractId?: string; unitGroupId?: string; status?: UnitStatus; page?: number; pageSize?: number }
) {
  assertAreaAccess(actor, "units_requests", "read");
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
      const where: Prisma.UnitWhereInput = {
        archivedAt: null,
        ...(params.contractId ? { contractId: params.contractId } : {}),
        ...(params.unitGroupId ? { unitGroupId: params.unitGroupId } : {}),
        ...(params.status ? { status: params.status } : {}),
      };

      const items = await tx.unit.findMany({
        where,
        include: {
          unitGroup: { select: { id: true, code: true, nameEn: true, nameAr: true } },
          allocations: {
            where: { status: AllocationStatus.ACTIVE },
            include: { resident: { select: { id: true, name: true, nameAr: true } } },
          },
        },
        orderBy: { code: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const total = await tx.unit.count({ where });

      return { items, total, page, pageSize };
    }
  );
}

export async function createUnitGroup(
  actor: AuthenticatedContext,
  input: {
    contractId: string;
    code: string;
    nameEn: string;
    nameAr: string;
    offerExpiryDays?: number;
  }
) {
  assertAreaAccess(actor, "units_requests", "write");
  assertContractScope(actor, input.contractId);

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      await assertContractOperational(tx, input.contractId);
      const group = await tx.unitGroup.create({
        data: {
          contractId: input.contractId,
          code: input.code.trim(),
          nameEn: input.nameEn.trim(),
          nameAr: input.nameAr.trim(),
          offerExpiryDays: input.offerExpiryDays ?? 7,
        },
      });
      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: input.contractId,
        action: "UNIT_GROUP_CREATED",
        entityType: "UnitGroup",
        entityId: group.id,
        ipAddress: actor.ipAddress,
        after: group,
      });
      return group;
    }
  );
}

export async function createUnit(
  actor: AuthenticatedContext,
  input: {
    unitGroupId: string;
    code: string;
    unitType: string;
    maxFamilySize?: number;
  }
) {
  assertAreaAccess(actor, "units_requests", "write");

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const group = await tx.unitGroup.findFirst({
        where: { id: input.unitGroupId, archivedAt: null },
      });
      if (!group) throw new AppError("NOT_FOUND", "Unit group not found.");
      await assertContractOperational(tx, group.contractId);

      const unit = await tx.unit.create({
        data: {
          contractId: group.contractId,
          unitGroupId: group.id,
          code: input.code.trim(),
          unitType: input.unitType.trim(),
          maxFamilySize: input.maxFamilySize ?? 4,
          status: UnitStatus.AVAILABLE,
          readiness: UnitReadiness.READY,
        },
      });
      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: group.contractId,
        action: "UNIT_CREATED",
        entityType: "Unit",
        entityId: unit.id,
        ipAddress: actor.ipAddress,
        after: unit,
      });
      return unit;
    }
  );
}

export async function updateUnitReadiness(
  actor: AuthenticatedContext,
  unitId: string,
  input: { readiness: UnitReadiness; reason?: string; status?: UnitStatus }
) {
  assertAreaAccess(actor, "units_requests", "write");
  if (input.readiness === UnitReadiness.NOT_READY && !input.reason?.trim()) {
    throw new AppError("VALIDATION_ERROR", "Readiness reason is required when marking Not Ready.");
  }

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const unit = await tx.unit.findFirst({ where: { id: unitId, archivedAt: null } });
      if (!unit) throw new AppError("NOT_FOUND", "Unit not found.");
      assertContractScope(actor, unit.contractId);

      const updated = await tx.unit.update({
        where: { id: unit.id },
        data: {
          readiness: input.readiness,
          readinessReason: input.reason ?? null,
          ...(input.status ? { status: input.status } : {}),
          version: { increment: 1 },
        },
      });
      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: unit.contractId,
        action: "UNIT_READINESS_UPDATED",
        entityType: "Unit",
        entityId: unit.id,
        ipAddress: actor.ipAddress,
        before: { readiness: unit.readiness, status: unit.status },
        after: { readiness: updated.readiness, status: updated.status, reason: input.reason },
      });
      return updated;
    }
  );
}

export async function completeMoveOutHandover(
  actor: AuthenticatedContext,
  allocationId: string,
  input: { checklist: Record<string, boolean>; notes?: string; markReady?: boolean }
) {
  assertAreaAccess(actor, "units_requests", "write");

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const alloc = await tx.allocation.findFirst({
        where: { id: allocationId, status: AllocationStatus.ACTIVE },
      });
      if (!alloc) throw new AppError("NOT_FOUND", "Active allocation not found.");
      assertContractScope(actor, alloc.contractId);

      const today = new Date();
      await tx.allocation.update({
        where: { id: alloc.id },
        data: { status: AllocationStatus.VACATED, endDate: today, version: { increment: 1 } },
      });

      await tx.handoverInspection.create({
        data: {
          contractId: alloc.contractId,
          allocationId: alloc.id,
          unitId: alloc.unitId,
          type: HandoverType.MOVE_OUT,
          checklist: input.checklist,
          notes: input.notes ?? null,
          inspectorId: actor.userId,
        },
      });

      await tx.unit.update({
        where: { id: alloc.unitId },
        data: {
          status: UnitStatus.AVAILABLE,
          readiness: input.markReady === false ? UnitReadiness.NOT_READY : UnitReadiness.READY,
          readinessReason: input.markReady === false ? "Pending post-vacating inspection" : null,
        },
      });

      return { allocationId: alloc.id, vacated: true };
    }
  );
}

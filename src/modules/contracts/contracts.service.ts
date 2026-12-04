import crypto from "node:crypto";
import {
  BillingCycle,
  ContractStatus,
  DeductionRuleType,
  Prisma,
  RoleType,
} from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess, assertContractScope } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { toMinorUnits } from "@/lib/db/money";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";

export async function listContracts(
  actor: AuthenticatedContext,
  params: { search?: string; status?: ContractStatus; clientId?: string; page?: number; pageSize?: number }
) {
  assertAreaAccess(actor, "clients_contracts", "read");

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
  const search = params.search?.trim();

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const where: Prisma.ContractWhereInput = {
        archivedAt: null,
        ...(params.status ? { status: params.status } : {}),
        ...(params.clientId ? { clientId: params.clientId } : {}),
        ...(search
          ? {
              OR: [
                { number: { contains: search, mode: "insensitive" } },
                { titleEn: { contains: search, mode: "insensitive" } },
                { titleAr: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      };

      const items = await tx.contract.findMany({
        where,
        include: {
          client: { select: { id: true, nameEn: true, nameAr: true } },
          _count: { select: { clauses: true, positions: true, unitGroups: true } },
        },
        orderBy: { startDate: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const total = await tx.contract.count({ where });

      return { items, total, page, pageSize };
    }
  );
}

export async function getContractById(actor: AuthenticatedContext, contractId: string) {
  assertAreaAccess(actor, "clients_contracts", "read");

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const contract = await tx.contract.findFirst({
        where: { id: contractId, archivedAt: null },
      });
      if (!contract) {
        throw new AppError("NOT_FOUND", "Contract not found.");
      }
      const client = await tx.client.findUniqueOrThrow({ where: { id: contract.clientId } });
      const clauses = await tx.contractClause.findMany({
        where: { contractId: contract.id },
        orderBy: [{ code: "asc" }, { versionNumber: "desc" }],
      });
      const memberships = await tx.contractMembership.findMany({
        where: { contractId: contract.id },
        include: { user: { select: { id: true, name: true, nameAr: true, email: true } } },
      });
      const documents = await tx.document.findMany({
        where: { contractId: contract.id, archivedAt: null },
      });
      return { ...contract, client, clauses, memberships, documents };
    }
  );
}

export async function createContract(
  actor: AuthenticatedContext,
  input: {
    clientId: string;
    number: string;
    titleEn: string;
    titleAr: string;
    startDate: string;
    endDate: string;
    value: string;
    billingCycle?: BillingCycle;
    vatRate?: string;
  }
) {
  assertAreaAccess(actor, "clients_contracts", "write");

  const start = new Date(input.startDate);
  const end = new Date(input.endDate);
  if (end <= start) {
    throw new AppError("VALIDATION_ERROR", "Contract endDate must be after startDate.");
  }

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const existingNum = await tx.contract.findUnique({ where: { number: input.number.trim() } });
    if (existingNum) {
      throw new AppError("DUPLICATE_RECORD", "BR-01: Contract number already exists.");
    }

    const client = await tx.client.findFirst({
      where: { id: input.clientId, archivedAt: null },
    });
    if (!client) {
      throw new AppError("NOT_FOUND", "Client not found.");
    }

    const created = await tx.contract.create({
      data: {
        clientId: input.clientId,
        number: input.number.trim(),
        titleEn: input.titleEn.trim(),
        titleAr: input.titleAr.trim(),
        status: ContractStatus.DRAFT,
        startDate: start,
        endDate: end,
        value: input.value,
        billingCycle: input.billingCycle ?? BillingCycle.MONTHLY,
        vatRate: input.vatRate ?? "0.14",
      },
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId: created.id,
      action: "CONTRACT_CREATED",
      entityType: "Contract",
      entityId: created.id,
      ipAddress: actor.ipAddress,
      after: created,
    });

    return created;
  });
}

export async function addOrVersionClause(
  actor: AuthenticatedContext,
  contractId: string,
  input: {
    clauseGroupId?: string;
    code: string;
    titleEn: string;
    titleAr: string;
    descriptionEn: string;
    descriptionAr: string;
    effectiveFrom: string;
    effectiveTo?: string | null;
    targetMetric: string;
    targetValue: string;
    unitOfMeasure: string;
    deductionRuleType: DeductionRuleType;
    deductionAmount: string;
    deductionCap?: string | null;
  }
) {
  assertAreaAccess(actor, "clients_contracts", "write");
  assertContractScope(actor, contractId);

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const contract = await tx.contract.findFirst({
      where: { id: contractId, archivedAt: null },
    });
    if (!contract) throw new AppError("NOT_FOUND", "Contract not found.");

    if (
      contract.status === ContractStatus.EXPIRED ||
      contract.status === ContractStatus.TERMINATED
    ) {
      throw new AppError(
        "BUSINESS_RULE_VIOLATION",
        "BR-17: Expired or terminated contracts accept no new clause operations."
      );
    }

    if (input.clauseGroupId) {
      const prev = await tx.contractClause.findFirst({
        where: {
          contractId,
          clauseGroupId: input.clauseGroupId,
          isCurrent: true,
        },
      });
      if (!prev) throw new AppError("NOT_FOUND", "Clause not found.");

      await tx.contractClause.update({
        where: { id: prev.id },
        data: { isCurrent: false, effectiveTo: new Date(input.effectiveFrom) },
      });

      const nextClause = await tx.contractClause.create({
        data: {
          contractId,
          clauseGroupId: prev.clauseGroupId,
          versionNumber: prev.versionNumber + 1,
          code: input.code.trim(),
          titleEn: input.titleEn.trim(),
          titleAr: input.titleAr.trim(),
          descriptionEn: input.descriptionEn,
          descriptionAr: input.descriptionAr,
          effectiveFrom: new Date(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? new Date(input.effectiveTo) : null,
          targetMetric: input.targetMetric,
          targetValue: input.targetValue,
          unitOfMeasure: input.unitOfMeasure,
          deductionRuleType: input.deductionRuleType,
          deductionAmount: input.deductionAmount,
          deductionCap: input.deductionCap ?? null,
          isCurrent: true,
        },
      });

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId,
        action: "CLAUSE_VERSIONED",
        entityType: "ContractClause",
        entityId: nextClause.id,
        ipAddress: actor.ipAddress,
        before: prev,
        after: nextClause,
      });

      return nextClause;
    }

    const created = await tx.contractClause.create({
      data: {
        contractId,
        clauseGroupId: crypto.randomUUID(),
        versionNumber: 1,
        code: input.code.trim(),
        titleEn: input.titleEn.trim(),
        titleAr: input.titleAr.trim(),
        descriptionEn: input.descriptionEn,
        descriptionAr: input.descriptionAr,
        effectiveFrom: new Date(input.effectiveFrom),
        effectiveTo: input.effectiveTo ? new Date(input.effectiveTo) : null,
        targetMetric: input.targetMetric,
        targetValue: input.targetValue,
        unitOfMeasure: input.unitOfMeasure,
        deductionRuleType: input.deductionRuleType,
        deductionAmount: input.deductionAmount,
        deductionCap: input.deductionCap ?? null,
        isCurrent: true,
      },
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId,
      action: "CLAUSE_CREATED",
      entityType: "ContractClause",
      entityId: created.id,
      ipAddress: actor.ipAddress,
      after: created,
    });

    return created;
  });
}

/**
 * BR-17: Contract cannot be activated without client, dates, value > 0, and at least one clause.
 */
export async function activateContract(actor: AuthenticatedContext, contractId: string, version: number) {
  assertAreaAccess(actor, "clients_contracts", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const contract = await tx.contract.findFirst({
      where: { id: contractId, archivedAt: null },
      include: { clauses: { where: { isCurrent: true } } },
    });
    if (!contract) throw new AppError("NOT_FOUND", "Contract not found.");

    if (contract.status !== ContractStatus.DRAFT) {
      throw new AppError("BUSINESS_RULE_VIOLATION", "Only draft contracts can be activated.");
    }
    if (
      !contract.clientId ||
      contract.endDate <= contract.startDate ||
      toMinorUnits(contract.value) <= 0n ||
      contract.clauses.length === 0
    ) {
      throw new AppError(
        "BUSINESS_RULE_VIOLATION",
        "BR-17: Contract requires client, valid dates, positive value, and at least one clause before activation."
      );
    }

    const updated = await tx.contract.updateMany({
      where: { id: contractId, version, status: ContractStatus.DRAFT },
      data: {
        status: ContractStatus.ACTIVE,
        activatedAt: new Date(),
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw new AppError("STALE_VERSION", "BR-03: Contract was modified concurrently.");
    }

    const active = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    await recordAudit(tx, {
      actorId: actor.userId,
      contractId,
      action: "CONTRACT_ACTIVATED",
      entityType: "Contract",
      entityId: contractId,
      ipAddress: actor.ipAddress,
      before: { status: ContractStatus.DRAFT },
      after: { status: ContractStatus.ACTIVE },
    });
    return active;
  });
}

export async function terminateContract(
  actor: AuthenticatedContext,
  contractId: string,
  version: number,
  reason: string
) {
  assertAreaAccess(actor, "clients_contracts", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const contract = await tx.contract.findFirst({
      where: { id: contractId, archivedAt: null },
    });
    if (!contract) throw new AppError("NOT_FOUND", "Contract not found.");
    if (contract.status !== ContractStatus.ACTIVE) {
      throw new AppError("BUSINESS_RULE_VIOLATION", "Only active contracts can be terminated.");
    }

    const updated = await tx.contract.updateMany({
      where: { id: contractId, version, status: ContractStatus.ACTIVE },
      data: {
        status: ContractStatus.TERMINATED,
        terminatedAt: new Date(),
        terminationReason: reason,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw new AppError("STALE_VERSION", "BR-03: Contract was modified concurrently.");
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId,
      action: "CONTRACT_TERMINATED",
      entityType: "Contract",
      entityId: contractId,
      ipAddress: actor.ipAddress,
      before: { status: ContractStatus.ACTIVE },
      after: { status: ContractStatus.TERMINATED, reason },
    });

    return tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  });
}

export async function renewContract(
  actor: AuthenticatedContext,
  contractId: string,
  input: { number: string; startDate: string; endDate: string; value?: string }
) {
  assertAreaAccess(actor, "clients_contracts", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const prev = await tx.contract.findFirst({
      where: { id: contractId, archivedAt: null },
      include: { clauses: { where: { isCurrent: true } } },
    });
    if (!prev) throw new AppError("NOT_FOUND", "Contract not found.");

    const dup = await tx.contract.findUnique({ where: { number: input.number.trim() } });
    if (dup) throw new AppError("DUPLICATE_RECORD", "BR-01: Contract number already exists.");

    const renewed = await tx.contract.create({
      data: {
        clientId: prev.clientId,
        number: input.number.trim(),
        titleEn: prev.titleEn,
        titleAr: prev.titleAr,
        status: ContractStatus.DRAFT,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
        value: input.value ?? prev.value,
        billingCycle: prev.billingCycle,
        vatRate: prev.vatRate,
        renewedFromId: prev.id,
      },
    });

    for (const c of prev.clauses) {
      await tx.contractClause.create({
        data: {
          contractId: renewed.id,
          clauseGroupId: crypto.randomUUID(),
          versionNumber: 1,
          code: c.code,
          titleEn: c.titleEn,
          titleAr: c.titleAr,
          descriptionEn: c.descriptionEn,
          descriptionAr: c.descriptionAr,
          effectiveFrom: new Date(input.startDate),
          targetMetric: c.targetMetric,
          targetValue: c.targetValue,
          unitOfMeasure: c.unitOfMeasure,
          deductionRuleType: c.deductionRuleType,
          deductionAmount: c.deductionAmount,
          deductionCap: c.deductionCap,
          isCurrent: true,
        },
      });
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId: renewed.id,
      action: "CONTRACT_RENEWED",
      entityType: "Contract",
      entityId: renewed.id,
      ipAddress: actor.ipAddress,
      after: { renewedFromId: prev.id, number: renewed.number },
    });

    return renewed;
  });
}

export async function assignContractSupervisor(
  actor: AuthenticatedContext,
  contractId: string,
  userId: string
) {
  assertAreaAccess(actor, "clients_contracts", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const membership = await tx.contractMembership.upsert({
      where: {
        userId_contractId_role: {
          userId,
          contractId,
          role: RoleType.SUPERVISOR,
        },
      },
      create: { userId, contractId, role: RoleType.SUPERVISOR },
      update: {},
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId,
      action: "SUPERVISOR_ASSIGNED",
      entityType: "ContractMembership",
      entityId: membership.id,
      ipAddress: actor.ipAddress,
      after: { userId, contractId },
    });
    return membership;
  });
}

export async function assertContractOperational(
  tx: Prisma.TransactionClient,
  contractId: string
): Promise<void> {
  const c = await tx.contract.findFirst({
    where: { id: contractId, archivedAt: null },
    select: { status: true },
  });
  if (!c) throw new AppError("NOT_FOUND", "Contract not found.");
  if (c.status !== ContractStatus.ACTIVE) {
    throw new AppError(
      "BUSINESS_RULE_VIOLATION",
      "BR-17: Operational actions are only allowed on active contracts."
    );
  }
}

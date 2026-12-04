import { DeductionRuleType, RoleType, ViolationStatus } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess, assertContractScope, hasRole } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { compareMoney, minMoney, multiplyMoney, roundMoney } from "@/lib/db/money";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";

export interface DeductionBreakdown {
  ruleType: DeductionRuleType;
  baseAmount: string;
  unitsCount: string;
  periodValue: string;
  rawCalculated: string;
  cap: string | null;
  finalAmount: string;
}

export function calculateDeductionAmount(params: {
  ruleType: DeductionRuleType;
  deductionAmount: string;
  unitsCount: string;
  periodValue: string;
  deductionCap?: string | null;
}): DeductionBreakdown {
  let raw: string;

  switch (params.ruleType) {
    case DeductionRuleType.FIXED:
      raw = roundMoney(params.deductionAmount);
      break;
    case DeductionRuleType.PER_OCCURRENCE:
    case DeductionRuleType.PER_DELAY_DAY:
    case DeductionRuleType.PER_VACANT_POSITION_DAY:
      raw = multiplyMoney(params.deductionAmount, params.unitsCount);
      break;
    case DeductionRuleType.PERCENT_OF_PERIOD: {
      const pctFactor = (Number(params.deductionAmount) / 100).toFixed(6);
      raw = multiplyMoney(params.periodValue, pctFactor);
      break;
    }
  }

  const finalAmount =
    params.deductionCap && compareMoney(raw, params.deductionCap) > 0
      ? roundMoney(params.deductionCap)
      : raw;

  return {
    ruleType: params.ruleType,
    baseAmount: roundMoney(params.deductionAmount),
    unitsCount: params.unitsCount,
    periodValue: roundMoney(params.periodValue),
    rawCalculated: raw,
    cap: params.deductionCap ? roundMoney(params.deductionCap) : null,
    finalAmount: minMoney(finalAmount, finalAmount),
  };
}

export async function createViolation(
  actor: AuthenticatedContext,
  input: {
    contractId: string;
    clauseId: string;
    occurredOn: string;
    descriptionEn: string;
    descriptionAr: string;
    unitsCount?: string;
    periodValue?: string;
    submitImmediately?: boolean;
  }
) {
  assertAreaAccess(actor, "violations", "write");
  if (!actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR)) {
    throw new AppError("NOT_FOUND", "Resource not found.");
  }
  assertContractScope(actor, input.contractId);

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const clause = await tx.contractClause.findFirst({
        where: { id: input.clauseId, contractId: input.contractId },
      });
      if (!clause) throw new AppError("NOT_FOUND", "Contract clause not found.");

      const breakdown = calculateDeductionAmount({
        ruleType: clause.deductionRuleType,
        deductionAmount: clause.deductionAmount.toString(),
        unitsCount: input.unitsCount ?? "1",
        periodValue: input.periodValue ?? "0",
        deductionCap: clause.deductionCap?.toString() ?? null,
      });

      const violation = await tx.violation.create({
        data: {
          contractId: input.contractId,
          clauseId: clause.id,
          status: input.submitImmediately ? ViolationStatus.SUBMITTED : ViolationStatus.DRAFT,
          occurredOn: new Date(input.occurredOn),
          descriptionEn: input.descriptionEn,
          descriptionAr: input.descriptionAr,
          unitsCount: input.unitsCount ?? "1",
          periodValue: input.periodValue ?? "0",
          calculatedAmount: breakdown.finalAmount,
          calculationBreakdown: JSON.parse(JSON.stringify(breakdown)),
          createdById: actor.userId,
        },
      });

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: input.contractId,
        action: "VIOLATION_CREATED",
        entityType: "Violation",
        entityId: violation.id,
        ipAddress: actor.ipAddress,
        after: { status: violation.status, calculatedAmount: breakdown.finalAmount },
      });

      return violation;
    }
  );
}

export async function approveViolation(actor: AuthenticatedContext, violationId: string) {
  assertAreaAccess(actor, "violations", "approve");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const v = await tx.violation.findFirst({
      where: { id: violationId, archivedAt: null },
    });
    if (!v) throw new AppError("NOT_FOUND", "Violation not found.");

    if (v.status === ViolationStatus.CANCELLED) {
      throw new AppError("BUSINESS_RULE_VIOLATION", "Cancelled violation cannot be approved.");
    }

    const updated = await tx.violation.update({
      where: { id: v.id },
      data: {
        status: ViolationStatus.APPROVED,
        approvedById: actor.userId,
        approvedAt: new Date(),
        version: { increment: 1 },
      },
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId: v.contractId,
      action: "VIOLATION_APPROVED",
      entityType: "Violation",
      entityId: v.id,
      ipAddress: actor.ipAddress,
      before: { status: v.status },
      after: { status: ViolationStatus.APPROVED },
    });

    return updated;
  });
}

export async function addViolationComment(
  actor: AuthenticatedContext,
  violationId: string,
  input: { body: string; isObjection?: boolean }
) {
  assertAreaAccess(actor, "violations", "write");

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const v = await tx.violation.findFirst({ where: { id: violationId, archivedAt: null } });
      if (!v) throw new AppError("NOT_FOUND", "Violation not found.");

      return tx.violationComment.create({
        data: {
          contractId: v.contractId,
          violationId: v.id,
          authorId: actor.userId,
          body: input.body.trim(),
          isObjection: Boolean(input.isObjection),
        },
      });
    }
  );
}

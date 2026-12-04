import {
  AllocationStatus,
  AssignmentStatus,
  DecisionOutcome,
  HandoverType,
  OfferExpiryPolicy,
  OfferStatus,
  Prisma,
  RequestStatus,
  RequestType,
  RoleType,
  UnitReadiness,
  UnitStatus,
} from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess, assertContractScope, hasRole } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";
import { assertContractOperational } from "@/modules/contracts/contracts.service";
import { assertValidRequestTransition, resolveResubmittedAt } from "./state-machine";

/**
 * BR-10: Evaluate eligibility rules and store immutable snapshot.
 */
async function evaluateAndStoreEligibility(
  tx: Prisma.TransactionClient,
  params: {
    contractId: string;
    requestId: string;
    unitGroupId: string;
    requesterId: string;
    unitMaxFamilySize?: number;
    stage: "REVIEW" | "OFFER" | "ALLOCATION";
    actorId: string;
    manualChecklist?: Record<string, boolean>;
  }
): Promise<{ passed: boolean; results: Record<string, unknown> }> {
  const rule = await tx.eligibilityRule.findFirst({
    where: { unitGroupId: params.unitGroupId, isActive: true },
    orderBy: { createdAt: "desc" },
  });

  const emp = await tx.employee.findUnique({
    where: { userId: params.requesterId },
    include: {
      assignments: {
        where: { status: AssignmentStatus.ACTIVE },
        include: { position: { include: { jobTitle: true } } },
      },
    },
  });

  const activeAlloc = await tx.allocation.findFirst({
    where: { residentUserId: params.requesterId, status: AllocationStatus.ACTIVE },
  });

  const activeExclusion = await tx.request.findFirst({
    where: {
      requesterId: params.requesterId,
      unitGroupId: params.unitGroupId,
      status: RequestStatus.EXCLUDED,
    },
  });

  const now = new Date();
  const serviceMonths = emp
    ? (now.getUTCFullYear() - emp.hireDate.getUTCFullYear()) * 12 +
      (now.getUTCMonth() - emp.hireDate.getUTCMonth())
    : 0;
  const jobGrade = emp?.assignments[0]?.position.jobTitle.grade ?? 1;
  const familySize = emp?.familySize ?? 1;

  const checks: Record<string, boolean> = {
    minServiceMonths: rule ? serviceMonths >= rule.minServiceMonths : true,
    minJobGrade: rule ? jobGrade >= rule.minJobGrade : true,
    noActiveAllocation: rule?.requireNoActiveAllocation ? !activeAlloc : true,
    noActiveExclusion: rule?.requireNoActiveExclusion ? !activeExclusion : true,
    familySizeFitsUnit:
      params.unitMaxFamilySize !== undefined ? familySize <= params.unitMaxFamilySize : true,
  };

  const passed = Object.values(checks).every(Boolean);

  await tx.eligibilityCheck.create({
    data: {
      contractId: params.contractId,
      requestId: params.requestId,
      stage: params.stage,
      passed,
      rulesSnapshot: (rule ?? { default: true }) as unknown as Prisma.InputJsonValue,
      results: checks as unknown as Prisma.InputJsonValue,
      manualChecklist: params.manualChecklist as Prisma.InputJsonValue | undefined,
      checkedById: params.actorId,
    },
  });

  return { passed, results: checks };
}

export async function createRequest(
  actor: AuthenticatedContext,
  input: {
    contractId: string;
    type: RequestType;
    unitGroupId?: string | null;
    preferredUnitType?: string | null;
    payload?: Record<string, unknown>;
    submitImmediately?: boolean;
    idempotencyKey?: string;
  }
) {
  assertAreaAccess(actor, "units_requests", "write");
  assertContractScope(actor, input.contractId);

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      // BR-02: Idempotency key check
      if (input.idempotencyKey) {
        const existingIdem = await tx.idempotencyRecord.findUnique({
          where: {
            userId_endpoint_key: {
              userId: actor.userId,
              endpoint: "POST:/api/v1/requests",
              key: input.idempotencyKey,
            },
          },
        });
        if (existingIdem) {
          return existingIdem.responseBody as unknown as Awaited<ReturnType<typeof tx.request.create>>;
        }
      }

      await assertContractOperational(tx, input.contractId);

      const status = input.submitImmediately ? RequestStatus.SUBMITTED : RequestStatus.DRAFT;
      const submittedAt = input.submitImmediately ? new Date() : null;

      let created;
      try {
        created = await tx.request.create({
          data: {
            contractId: input.contractId,
            requesterId: actor.userId,
            unitGroupId: input.unitGroupId ?? null,
            type: input.type,
            status,
            submittedAt,
            preferredUnitType: input.preferredUnitType ?? null,
            payload: (input.payload ?? {}) as Prisma.InputJsonValue,
          },
        });
      } catch {
        throw new AppError(
          "DUPLICATE_RECORD",
          "An open application already exists for this unit group and request type."
        );
      }

      // Default approval chain
      const chain: RoleType[] =
        input.type === RequestType.UNIT_APPLICATION || input.type === RequestType.TRANSFER
          ? [RoleType.SUPERVISOR, RoleType.ADMIN]
          : [RoleType.SUPERVISOR];

      await tx.approvalStep.createMany({
        data: chain.map((role, i) => ({
          contractId: input.contractId,
          requestId: created.id,
          stepOrder: i + 1,
          role,
        })),
      });

      if (input.idempotencyKey) {
        await tx.idempotencyRecord.create({
          data: {
            userId: actor.userId,
            endpoint: "POST:/api/v1/requests",
            key: input.idempotencyKey,
            responseCode: 201,
            responseBody: JSON.parse(JSON.stringify(created)),
          },
        });
      }

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: input.contractId,
        action: "REQUEST_CREATED",
        entityType: "Request",
        entityId: created.id,
        ipAddress: actor.ipAddress,
        after: { type: created.type, status: created.status },
      });

      return created;
    }
  );
}

export async function resubmitReturnedRequest(
  actor: AuthenticatedContext,
  requestId: string,
  payload?: Record<string, unknown>,
  graceDays = 14
) {
  assertAreaAccess(actor, "units_requests", "write");

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const reqRow = await tx.request.findFirst({ where: { id: requestId, archivedAt: null } });
      if (!reqRow || reqRow.requesterId !== actor.userId) {
        throw new AppError("NOT_FOUND", "Request not found.");
      }

      assertValidRequestTransition(reqRow.type, reqRow.status, RequestStatus.SUBMITTED);

      // BR-06: Preserve original submittedAt if resubmitted within graceDays
      const submittedAt = resolveResubmittedAt({
        originalSubmittedAt: reqRow.submittedAt,
        returnedAt: reqRow.returnedAt,
        now: new Date(),
        graceDays,
      });

      const updated = await tx.request.update({
        where: { id: reqRow.id },
        data: {
          status: RequestStatus.SUBMITTED,
          submittedAt,
          ...(payload ? { payload: payload as Prisma.InputJsonValue } : {}),
          version: { increment: 1 },
        },
      });

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: reqRow.contractId,
        action: "REQUEST_RESUBMITTED",
        entityType: "Request",
        entityId: reqRow.id,
        ipAddress: actor.ipAddress,
        after: { submittedAt },
      });

      return updated;
    }
  );
}

export async function decideOnRequest(
  actor: AuthenticatedContext,
  requestId: string,
  input: {
    outcome: DecisionOutcome;
    reason?: string;
    supersedesDecisionId?: string;
    manualChecklist?: Record<string, boolean>;
  }
) {
  assertAreaAccess(actor, "units_requests", "write");
  if (!actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR)) {
    throw new AppError("NOT_FOUND", "Request not found.");
  }

  if (input.outcome !== DecisionOutcome.APPROVE && !input.reason?.trim()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A reason is mandatory for reject, return, or exclude decisions."
    );
  }

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const reqRow = await tx.request.findFirst({
        where: { id: requestId, archivedAt: null },
        include: { approvalSteps: { orderBy: { stepOrder: "asc" } } },
      });
      if (!reqRow) throw new AppError("NOT_FOUND", "Request not found.");
      assertContractScope(actor, reqRow.contractId);

      // BR-08: Nobody approves their own request
      if (reqRow.requesterId === actor.userId && input.outcome === DecisionOutcome.APPROVE) {
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          "BR-08: You cannot approve your own request."
        );
      }

      // BR-09: Immutable decisions (corrections reference supersedesDecisionId)
      const decision = await tx.decision.create({
        data: {
          contractId: reqRow.contractId,
          requestId: reqRow.id,
          stepOrder: reqRow.currentStepOrder,
          actorId: actor.userId,
          outcome: input.outcome,
          reason: input.reason ?? null,
          supersedesId: input.supersedesDecisionId ?? null,
        },
      });

      let nextStatus: RequestStatus;
      let nextStepOrder = reqRow.currentStepOrder;

      if (input.outcome === DecisionOutcome.REJECT) {
        nextStatus = RequestStatus.REJECTED;
      } else if (input.outcome === DecisionOutcome.RETURN) {
        nextStatus = RequestStatus.RETURNED;
      } else if (input.outcome === DecisionOutcome.EXCLUDE) {
        nextStatus = RequestStatus.EXCLUDED;
      } else {
        // APPROVE
        const currentStep = reqRow.approvalSteps.find(
          (s) => s.stepOrder === reqRow.currentStepOrder
        );
        if (currentStep) {
          await tx.approvalStep.update({
            where: { id: currentStep.id },
            data: { status: "APPROVED" },
          });
        }

        const hasNextStep = reqRow.approvalSteps.some(
          (s) => s.stepOrder > reqRow.currentStepOrder
        );
        if (hasNextStep) {
          nextStepOrder = reqRow.currentStepOrder + 1;
          nextStatus = RequestStatus.UNDER_REVIEW;
        } else if (reqRow.type === RequestType.UNIT_APPLICATION) {
          // Final approval on UNIT_APPLICATION -> check eligibility and place on waiting list
          if (reqRow.unitGroupId) {
            const elig = await evaluateAndStoreEligibility(tx, {
              contractId: reqRow.contractId,
              requestId: reqRow.id,
              unitGroupId: reqRow.unitGroupId,
              requesterId: reqRow.requesterId,
              stage: "REVIEW",
              actorId: actor.userId,
              manualChecklist: input.manualChecklist,
            });
            if (!elig.passed) {
              nextStatus = RequestStatus.EXCLUDED;
            } else {
              nextStatus = RequestStatus.WAITLISTED;
              await tx.waitingListEntry.upsert({
                where: { requestId: reqRow.id },
                create: {
                  contractId: reqRow.contractId,
                  unitGroupId: reqRow.unitGroupId,
                  unitType: reqRow.preferredUnitType ?? "STANDARD",
                  requestId: reqRow.id,
                  applicantId: reqRow.requesterId,
                  submittedAt: reqRow.submittedAt ?? reqRow.createdAt,
                  sequence: reqRow.sequence,
                  isActive: true,
                },
                update: { isActive: true },
              });
            }
          } else {
            nextStatus = RequestStatus.APPROVED;
          }
        } else {
          nextStatus = RequestStatus.APPROVED;
        }
      }

      if (nextStatus !== reqRow.status) {
        assertValidRequestTransition(reqRow.type, reqRow.status, nextStatus);
      }

      const updated = await tx.request.update({
        where: { id: reqRow.id },
        data: {
          status: nextStatus,
          currentStepOrder: nextStepOrder,
          ...(nextStatus === RequestStatus.RETURNED ? { returnedAt: new Date() } : {}),
          version: { increment: 1 },
        },
      });

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: reqRow.contractId,
        action: `REQUEST_DECISION_${input.outcome}`,
        entityType: "Request",
        entityId: reqRow.id,
        ipAddress: actor.ipAddress,
        after: { decisionId: decision.id, status: updated.status },
      });

      return { request: updated, decision };
    }
  );
}

/**
 * Waiting list view: Applicants see their own position only; Supervisors/Admin see ordered queue.
 */
export async function getWaitingList(
  actor: AuthenticatedContext,
  unitGroupId: string,
  unitType?: string
) {
  assertAreaAccess(actor, "units_requests", "read");

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const entries = await tx.waitingListEntry.findMany({
        where: {
          unitGroupId,
          isActive: true,
          ...(unitType ? { unitType } : {}),
        },
        orderBy: [{ submittedAt: "asc" }, { sequence: "asc" }],
      });

      if (actor.isAdmin || hasRole(actor, RoleType.SUPERVISOR)) {
        return entries.map((e, idx) => ({ ...e, position: idx + 1 }));
      }

      // Applicant sees only their own position
      const ownIdx = entries.findIndex((e) => e.applicantId === actor.userId);
      if (ownIdx === -1) return [];
      const own = entries[ownIdx]!;
      return [{ id: own.id, unitGroupId: own.unitGroupId, unitType: own.unitType, position: ownIdx + 1 }];
    }
  );
}

/**
 * BR-04, BR-05, BR-07, BR-10: Offer a unit to the next eligible waitlisted applicant.
 * Uses FOR UPDATE lock on the unit row to prevent concurrent double-offers.
 */
export async function offerUnitToWaitlist(
  actor: AuthenticatedContext,
  input: {
    unitId: string;
    requestId: string;
    skipReason?: string;
  }
) {
  assertAreaAccess(actor, "units_requests", "write");
  if (!actor.isAdmin && !hasRole(actor, RoleType.SUPERVISOR)) {
    throw new AppError("NOT_FOUND", "Resource not found.");
  }

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      // BR-04: Lock unit row FOR UPDATE
      const lockedUnits = await tx.$queryRaw<
        Array<{
          id: string;
          contractId: string;
          unitGroupId: string;
          unitType: string;
          maxFamilySize: number;
          status: string;
          readiness: string;
        }>
      >`SELECT "id", "contractId", "unitGroupId", "unitType", "maxFamilySize", "status"::text, "readiness"::text FROM "units" WHERE "id" = ${input.unitId}::uuid FOR UPDATE`;

      const unit = lockedUnits[0];
      if (!unit) throw new AppError("NOT_FOUND", "Unit not found.");
      assertContractScope(actor, unit.contractId);

      if (unit.status !== UnitStatus.AVAILABLE || unit.readiness !== UnitReadiness.READY) {
        // BR-05: Applicant stays on waiting list; never auto-reject
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          "BR-04: Unit must be Available and Ready to offer."
        );
      }

      const reqRow = await tx.request.findFirst({
        where: { id: input.requestId, status: RequestStatus.WAITLISTED },
        include: { waitingListEntry: true },
      });
      if (!reqRow || !reqRow.waitingListEntry) {
        throw new AppError("NOT_FOUND", "Waitlisted request not found.");
      }

      // Check waiting order (BR-07)
      const queue = await tx.waitingListEntry.findMany({
        where: {
          unitGroupId: unit.unitGroupId,
          unitType: unit.unitType,
          isActive: true,
        },
        orderBy: [{ submittedAt: "asc" }, { sequence: "asc" }],
      });

      const firstInQueue = queue[0];
      if (firstInQueue && firstInQueue.requestId !== reqRow.id) {
        if (!actor.isAdmin || !input.skipReason?.trim()) {
          throw new AppError(
            "BUSINESS_RULE_VIOLATION",
            "BR-07: Skipping waiting list order requires Admin role and a mandatory reason."
          );
        }
      }

      // BR-10: Re-check eligibility at offer time
      const elig = await evaluateAndStoreEligibility(tx, {
        contractId: unit.contractId,
        requestId: reqRow.id,
        unitGroupId: unit.unitGroupId,
        requesterId: reqRow.requesterId,
        unitMaxFamilySize: unit.maxFamilySize,
        stage: "OFFER",
        actorId: actor.userId,
      });
      if (!elig.passed) {
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          "BR-10: Applicant failed eligibility re-check at offer time."
        );
      }

      const group = await tx.unitGroup.findUniqueOrThrow({ where: { id: unit.unitGroupId } });
      const expiresAt = new Date(Date.now() + group.offerExpiryDays * 86_400_000);

      const offer = await tx.unitOffer.create({
        data: {
          contractId: unit.contractId,
          requestId: reqRow.id,
          unitId: unit.id,
          offeredById: actor.userId,
          status: OfferStatus.PENDING,
          expiresAt,
          skipReason: input.skipReason ?? null,
        },
      });

      await tx.unit.update({
        where: { id: unit.id },
        data: { status: UnitStatus.RESERVED, version: { increment: 1 } },
      });

      await tx.request.update({
        where: { id: reqRow.id },
        data: { status: RequestStatus.OFFERED, version: { increment: 1 } },
      });

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: unit.contractId,
        action: input.skipReason ? "UNIT_OFFERED_WITH_SKIP" : "UNIT_OFFERED",
        entityType: "UnitOffer",
        entityId: offer.id,
        ipAddress: actor.ipAddress,
        after: { unitId: unit.id, requestId: reqRow.id, skipReason: input.skipReason ?? null },
      });

      return offer;
    }
  );
}

/**
 * Resident accepts or declines a UnitOffer. Accepting re-checks eligibility (BR-10) and
 * allocates the unit + creates MOVE_IN handover inspection.
 */
export async function respondToUnitOffer(
  actor: AuthenticatedContext,
  offerId: string,
  accept: boolean,
  handoverChecklist?: Record<string, boolean>
) {
  assertAreaAccess(actor, "units_requests", "write");

  return withDbContext(
    { userId: actor.userId, isAdmin: actor.isAdmin, contractIds: actor.contractIds },
    async (tx) => {
      const offer = await tx.unitOffer.findUnique({
        where: { id: offerId },
        include: {
          request: true,
          unit: { include: { unitGroup: true } },
        },
      });
      if (!offer) throw new AppError("NOT_FOUND", "Offer not found.");

      if (!actor.isAdmin && offer.request.requesterId !== actor.userId) {
        throw new AppError("NOT_FOUND", "Offer not found.");
      }

      if (offer.status !== OfferStatus.PENDING) {
        throw new AppError("BUSINESS_RULE_VIOLATION", "Offer is no longer pending.");
      }

      if (!accept) {
        await tx.unitOffer.update({
          where: { id: offer.id },
          data: { status: OfferStatus.DECLINED, respondedAt: new Date(), version: { increment: 1 } },
        });
        await tx.unit.update({
          where: { id: offer.unitId },
          data: { status: UnitStatus.AVAILABLE, version: { increment: 1 } },
        });

        const keep = offer.unit.unitGroup.offerExpiryPolicy === OfferExpiryPolicy.KEEP_POSITION;
        await tx.waitingListEntry.updateMany({
          where: { requestId: offer.requestId },
          data: { isActive: keep, removedReason: keep ? null : "Offer declined" },
        });
        await tx.request.update({
          where: { id: offer.requestId },
          data: {
            status: keep ? RequestStatus.WAITLISTED : RequestStatus.CANCELLED,
            version: { increment: 1 },
          },
        });
        return { status: OfferStatus.DECLINED };
      }

      // BR-10: Re-check eligibility at allocation time
      const elig = await evaluateAndStoreEligibility(tx, {
        contractId: offer.contractId,
        requestId: offer.requestId,
        unitGroupId: offer.unit.unitGroupId,
        requesterId: offer.request.requesterId,
        unitMaxFamilySize: offer.unit.maxFamilySize,
        stage: "ALLOCATION",
        actorId: actor.userId,
      });
      if (!elig.passed) {
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          "BR-10: Applicant failed eligibility re-check at allocation time."
        );
      }

      await tx.unitOffer.update({
        where: { id: offer.id },
        data: { status: OfferStatus.ACCEPTED, respondedAt: new Date(), version: { increment: 1 } },
      });

      const allocation = await tx.allocation.create({
        data: {
          contractId: offer.contractId,
          unitId: offer.unitId,
          residentUserId: offer.request.requesterId,
          requestId: offer.requestId,
          status: AllocationStatus.ACTIVE,
          startDate: new Date(),
        },
      });

      await tx.handoverInspection.create({
        data: {
          contractId: offer.contractId,
          allocationId: allocation.id,
          unitId: offer.unitId,
          type: HandoverType.MOVE_IN,
          checklist: handoverChecklist ?? { keysHanded: true, utilitiesChecked: true },
          inspectorId: actor.userId,
        },
      });

      await tx.unit.update({
        where: { id: offer.unitId },
        data: { status: UnitStatus.OCCUPIED, version: { increment: 1 } },
      });

      await tx.waitingListEntry.updateMany({
        where: { requestId: offer.requestId },
        data: { isActive: false },
      });

      await tx.request.update({
        where: { id: offer.requestId },
        data: { status: RequestStatus.FULFILLED, version: { increment: 1 } },
      });

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: offer.contractId,
        action: "UNIT_ALLOCATED",
        entityType: "Allocation",
        entityId: allocation.id,
        ipAddress: actor.ipAddress,
        after: { unitId: offer.unitId, residentUserId: offer.request.requesterId },
      });

      return { status: OfferStatus.ACCEPTED, allocationId: allocation.id };
    }
  );
}

import { RequestStatus, RequestType } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors";

const TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  DRAFT: [RequestStatus.SUBMITTED, RequestStatus.CANCELLED],
  SUBMITTED: [
    RequestStatus.UNDER_REVIEW,
    RequestStatus.RETURNED,
    RequestStatus.APPROVED,
    RequestStatus.REJECTED,
    RequestStatus.EXCLUDED,
    RequestStatus.WAITLISTED,
    RequestStatus.CANCELLED,
  ],
  UNDER_REVIEW: [
    RequestStatus.RETURNED,
    RequestStatus.APPROVED,
    RequestStatus.REJECTED,
    RequestStatus.EXCLUDED,
    RequestStatus.WAITLISTED,
    RequestStatus.CANCELLED,
  ],
  RETURNED: [RequestStatus.SUBMITTED, RequestStatus.CANCELLED],
  WAITLISTED: [RequestStatus.OFFERED, RequestStatus.EXCLUDED, RequestStatus.CANCELLED],
  OFFERED: [RequestStatus.FULFILLED, RequestStatus.WAITLISTED, RequestStatus.CANCELLED],
  APPROVED: [RequestStatus.FULFILLED, RequestStatus.CANCELLED],
  REJECTED: [],
  EXCLUDED: [],
  FULFILLED: [],
  CANCELLED: [],
};

const ALLOWED_STATUSES_BY_TYPE: Record<RequestType, Set<RequestStatus>> = {
  UNIT_APPLICATION: new Set([
    RequestStatus.DRAFT,
    RequestStatus.SUBMITTED,
    RequestStatus.UNDER_REVIEW,
    RequestStatus.RETURNED,
    RequestStatus.WAITLISTED,
    RequestStatus.OFFERED,
    RequestStatus.FULFILLED,
    RequestStatus.REJECTED,
    RequestStatus.EXCLUDED,
    RequestStatus.CANCELLED,
  ]),
  VACATING: new Set([
    RequestStatus.DRAFT,
    RequestStatus.SUBMITTED,
    RequestStatus.UNDER_REVIEW,
    RequestStatus.RETURNED,
    RequestStatus.APPROVED,
    RequestStatus.FULFILLED,
    RequestStatus.REJECTED,
    RequestStatus.CANCELLED,
  ]),
  TRANSFER: new Set([
    RequestStatus.DRAFT,
    RequestStatus.SUBMITTED,
    RequestStatus.UNDER_REVIEW,
    RequestStatus.RETURNED,
    RequestStatus.APPROVED,
    RequestStatus.FULFILLED,
    RequestStatus.REJECTED,
    RequestStatus.CANCELLED,
  ]),
  LEAVE: new Set([
    RequestStatus.DRAFT,
    RequestStatus.SUBMITTED,
    RequestStatus.UNDER_REVIEW,
    RequestStatus.RETURNED,
    RequestStatus.APPROVED,
    RequestStatus.REJECTED,
    RequestStatus.CANCELLED,
  ]),
  SECONDMENT: new Set([
    RequestStatus.DRAFT,
    RequestStatus.SUBMITTED,
    RequestStatus.UNDER_REVIEW,
    RequestStatus.RETURNED,
    RequestStatus.APPROVED,
    RequestStatus.REJECTED,
    RequestStatus.CANCELLED,
  ]),
  OVERTIME: new Set([
    RequestStatus.DRAFT,
    RequestStatus.SUBMITTED,
    RequestStatus.UNDER_REVIEW,
    RequestStatus.RETURNED,
    RequestStatus.APPROVED,
    RequestStatus.REJECTED,
    RequestStatus.CANCELLED,
  ]),
  MAINTENANCE: new Set([
    RequestStatus.DRAFT,
    RequestStatus.SUBMITTED,
    RequestStatus.UNDER_REVIEW,
    RequestStatus.APPROVED,
    RequestStatus.FULFILLED,
    RequestStatus.REJECTED,
    RequestStatus.CANCELLED,
  ]),
};

export function assertValidRequestTransition(
  type: RequestType,
  from: RequestStatus,
  to: RequestStatus
): void {
  if (!ALLOWED_STATUSES_BY_TYPE[type].has(to)) {
    throw new AppError(
      "BUSINESS_RULE_VIOLATION",
      `Status ${to} is not valid for request type ${type}.`
    );
  }
  if (!TRANSITIONS[from].includes(to)) {
    throw new AppError(
      "BUSINESS_RULE_VIOLATION",
      `Invalid request transition from ${from} to ${to}.`
    );
  }
}

/**
 * BR-06: Returned application keeps its original submittedAt if resubmitted within graceDays (default 14).
 */
export function resolveResubmittedAt(params: {
  originalSubmittedAt: Date | null;
  returnedAt: Date | null;
  now: Date;
  graceDays?: number;
}): Date {
  const graceDays = params.graceDays ?? 14;
  if (!params.originalSubmittedAt || !params.returnedAt) {
    return params.now;
  }
  const diffDays = (params.now.getTime() - params.returnedAt.getTime()) / 86_400_000;
  return diffDays <= graceDays ? params.originalSubmittedAt : params.now;
}

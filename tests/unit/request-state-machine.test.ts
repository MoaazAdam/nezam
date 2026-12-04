import { describe, expect, it } from "vitest";
import { RequestStatus, RequestType } from "@/generated/prisma/client";
import {
  assertValidRequestTransition,
  resolveResubmittedAt,
} from "@/modules/requests/state-machine";

describe("Phase 5: Request state machine & BR-06", () => {
  it("validates allowed transitions per request type", () => {
    expect(() =>
      assertValidRequestTransition(
        RequestType.UNIT_APPLICATION,
        RequestStatus.SUBMITTED,
        RequestStatus.WAITLISTED
      )
    ).not.toThrow();

    expect(() =>
      assertValidRequestTransition(
        RequestType.LEAVE,
        RequestStatus.SUBMITTED,
        RequestStatus.WAITLISTED
      )
    ).toThrow(/not valid/i);
  });

  it("BR-06: preserves original submittedAt if resubmitted within 14 days, else resets", () => {
    const orig = new Date("2026-01-01T10:00:00Z");
    const returned = new Date("2026-01-05T10:00:00Z");

    // 10 days later -> preserved
    const within = resolveResubmittedAt({
      originalSubmittedAt: orig,
      returnedAt: returned,
      now: new Date("2026-01-15T10:00:00Z"),
      graceDays: 14,
    });
    expect(within.toISOString()).toBe(orig.toISOString());

    // 20 days later -> new timestamp
    const late = new Date("2026-01-25T10:00:00Z");
    const after = resolveResubmittedAt({
      originalSubmittedAt: orig,
      returnedAt: returned,
      now: late,
      graceDays: 14,
    });
    expect(after.toISOString()).toBe(late.toISOString());
  });
});

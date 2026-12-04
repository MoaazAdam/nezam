import { describe, expect, it } from "vitest";
import { DeductionRuleType } from "@/generated/prisma/client";
import { calculateDeductionAmount } from "@/modules/compliance/compliance.service";

describe("Phase 6: Deduction rules & caps", () => {
  it("calculates FIXED, PER_OCCURRENCE, PERCENT_OF_PERIOD, and applies optional cap", () => {
    const fixed = calculateDeductionAmount({
      ruleType: DeductionRuleType.FIXED,
      deductionAmount: "500.00",
      unitsCount: "3",
      periodValue: "10000.00",
    });
    expect(fixed.finalAmount).toBe("500.00");

    const perDay = calculateDeductionAmount({
      ruleType: DeductionRuleType.PER_VACANT_POSITION_DAY,
      deductionAmount: "250.00",
      unitsCount: "5",
      periodValue: "10000.00",
      deductionCap: "1000.00",
    });
    expect(perDay.rawCalculated).toBe("1250.00");
    expect(perDay.finalAmount).toBe("1000.00");

    const pct = calculateDeductionAmount({
      ruleType: DeductionRuleType.PERCENT_OF_PERIOD,
      deductionAmount: "5",
      unitsCount: "1",
      periodValue: "20000.00",
    });
    expect(pct.finalAmount).toBe("1000.00");
  });
});

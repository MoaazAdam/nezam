import { describe, expect, it } from "vitest";
import { calculateWorkingLeaveDays } from "@/modules/hr/absences.service";

describe("BR-13: Working leave days calculation", () => {
  it("excludes Friday (5) and Saturday (6) weekends and company holidays", () => {
    // 2026-03-01 (Sun) to 2026-03-07 (Sat): Sun..Thu = 5 working days, Fri/Sat = 2 weekend days
    const holidays = new Set(["2026-03-03"]); // Tuesday holiday
    const days = calculateWorkingLeaveDays(
      new Date("2026-03-01"),
      new Date("2026-03-07"),
      [5, 6],
      holidays
    );
    expect(days).toBe(4);
  });
});

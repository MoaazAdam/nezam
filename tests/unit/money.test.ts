import { describe, expect, it } from "vitest";
import {
  addMoney,
  compareMoney,
  computeLineTotals,
  multiplyMoney,
  roundMoney,
  subtractMoney,
} from "@/lib/db/money";

describe("BR-23: Exact half-up decimal money arithmetic", () => {
  it("rounds half-up to 2 decimals without floating-point drift", () => {
    expect(roundMoney("10.005")).toBe("10.01");
    expect(roundMoney("10.004")).toBe("10.00");
    expect(roundMoney("1.005")).toBe("1.01");
    expect(roundMoney("-10.005")).toBe("-10.01");
    expect(addMoney("0.1", "0.2")).toBe("0.30");
  });

  it("computes line subtotal, VAT, and total from rounded lines", () => {
    const res = computeLineTotals({
      quantity: "3",
      unitPrice: "100.335", // rounds to 100.34
      vatRate: "0.14",
    });
    // 100.34 * 3 = 301.02; 301.02 * 0.14 = 42.1428 -> 42.14
    expect(res.lineSubtotal).toBe("301.02");
    expect(res.lineVat).toBe("42.14");
    expect(res.lineTotal).toBe("343.16");
  });

  it("handles subtraction, multiplication, and comparison", () => {
    expect(subtractMoney("500.00", "123.45")).toBe("376.55");
    expect(multiplyMoney("1000.00", "0.14")).toBe("140.00");
    expect(compareMoney("100.00", "99.99")).toBe(1);
    expect(compareMoney("100.00", "100")).toBe(0);
    expect(compareMoney("50.00", "100.00")).toBe(-1);
  });
});

import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildExcelWorkbook, sanitizeSpreadsheetCell } from "@/lib/exports/xlsx";

describe("Phase 7: Excel export & formula injection protection", () => {
  it("neutralizes dangerous leading formula characters", () => {
    expect(sanitizeSpreadsheetCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(sanitizeSpreadsheetCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell("-100")).toBe("'-100");
    expect(sanitizeSpreadsheetCell("@import")).toBe("'@import");
    expect(sanitizeSpreadsheetCell(1250.5)).toBe(1250.5);
  });

  it("generates an RTL Arabic workbook with sanitized cells", async () => {
    const buf = await buildExcelWorkbook({
      sheetName: "الفواتير",
      locale: "ar",
      columns: [
        { header: "الرقم", key: "num" },
        { header: "المبلغ", key: "amt" },
      ],
      rows: [{ num: "=1+1", amt: 500 }],
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet("الفواتير");
    expect(sheet).toBeDefined();
    expect(sheet?.views[0]?.rightToLeft).toBe(true);
    expect(sheet?.getRow(2).getCell(1).value).toBe("'=1+1");
    expect(sheet?.getRow(2).getCell(2).value).toBe(500);
  });
});

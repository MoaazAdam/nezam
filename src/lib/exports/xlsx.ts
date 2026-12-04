import ExcelJS from "exceljs";

/**
 * Escape spreadsheet formula injection (=, +, -, @, \t, \r) per OWASP / Section 6.9.
 */
export function sanitizeSpreadsheetCell(value: unknown): string | number | Date {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || value instanceof Date) return value;

  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export async function buildExcelWorkbook(params: {
  sheetName: string;
  locale: "ar" | "en";
  columns: Array<{ header: string; key: string; width?: number; numFmt?: string }>;
  rows: Array<Record<string, unknown>>;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Nezam";
  wb.created = new Date();

  const sheet = wb.addWorksheet(params.sheetName, {
    views: [{ rightToLeft: params.locale === "ar" }],
  });

  sheet.columns = params.columns.map((c) => ({
    header: sanitizeSpreadsheetCell(c.header) as string,
    key: c.key,
    width: c.width ?? 22,
    style: c.numFmt ? { numFmt: c.numFmt } : undefined,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };

  for (const row of params.rows) {
    const cleanRow: Record<string, string | number | Date> = {};
    for (const col of params.columns) {
      cleanRow[col.key] = sanitizeSpreadsheetCell(row[col.key]);
    }
    sheet.addRow(cleanRow);
  }

  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

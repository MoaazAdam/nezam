import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { recordAudit } from "@/modules/audit/audit.service";
import {
  buildInvoicesXlsxBuffer,
  createPdfExportJob,
  fetchInvoicesForExport,
} from "@/modules/exports/exports.service";

const createExportSchema = z.object({
  reportType: z.string().default("invoices"),
  format: z.enum(["pdf"]).default("pdf"),
  locale: z.enum(["ar", "en"]).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    assertAreaAccess(ctx, "invoices", "read");

    const sp = req.nextUrl.searchParams;
    const format = sp.get("format") === "pdf" ? "pdf" : "xlsx";
    const locale = sp.get("locale") === "en" ? "en" : sp.get("locale") === "ar" ? "ar" : ctx.locale;

    if (format === "pdf") {
      // PDF rendering uses Playwright and runs in the background worker (never on Vercel).
      const job = await createPdfExportJob(ctx, {
        reportType: sp.get("report") ?? "invoices",
        locale,
      });
      return ok({ id: job.id, status: job.status }, 202);
    }

    const invoices = await fetchInvoicesForExport({
      userId: ctx.userId,
      isAdmin: ctx.isAdmin,
      clientId: ctx.clientId,
      contractIds: ctx.contractIds,
    });

    await withDbContext(
      { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
      async (tx) => {
        await recordAudit(tx, {
          actorId: ctx.userId,
          action: "EXPORT_XLSX",
          entityType: "Invoice",
          ipAddress: ctx.ipAddress,
          after: { count: invoices.length, locale },
        });
      }
    );

    const xlsx = await buildInvoicesXlsxBuffer(locale, invoices);

    return new NextResponse(new Uint8Array(xlsx), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="nezam-invoices-${locale}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, createExportSchema);
    const locale = body.locale ?? ctx.locale;
    const job = await createPdfExportJob(ctx, {
      reportType: body.reportType,
      locale,
    });
    return ok({ id: job.id, status: job.status }, 202);
  } catch (err) {
    return handleApiError(err);
  }
}

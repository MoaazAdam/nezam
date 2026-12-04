import { ExportFormat, JobStatus, RoleType } from "@/generated/prisma/client";
import { getEnv } from "@/env";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { DbContext, withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { renderBilingualPdf } from "@/lib/exports/pdf";
import { buildExcelWorkbook } from "@/lib/exports/xlsx";
import { readPrivateFile, storePrivateFile } from "@/lib/storage/storage";
import { recordAudit } from "@/modules/audit/audit.service";

export async function fetchInvoicesForExport(dbCtx: DbContext) {
  return withDbContext(dbCtx, async (tx) => {
    return tx.invoice.findMany({
      where: { archivedAt: null },
      include: { contract: { select: { number: true } } },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
  });
}

export async function buildInvoicesPdfBuffer(
  locale: "ar" | "en",
  invoices: Awaited<ReturnType<typeof fetchInvoicesForExport>>
): Promise<Buffer> {
  return renderBilingualPdf({
    locale,
    title: locale === "ar" ? "تقرير الفواتير - نظام" : "Nezam Invoices Report",
    subtitle: new Date().toISOString().slice(0, 10),
    headers:
      locale === "ar"
        ? ["رقم الفاتورة", "العقد", "الحالة", "الإجمالي", "المدفوع"]
        : ["Invoice #", "Contract", "Status", "Total (EGP)", "Paid (EGP)"],
    rows: invoices.map((inv) => [
      inv.number ?? (locale === "ar" ? "مسودة" : "Draft"),
      inv.contract.number,
      inv.status,
      inv.totalAmount.toString(),
      inv.paidAmount.toString(),
    ]),
  });
}

export async function buildInvoicesXlsxBuffer(
  locale: "ar" | "en",
  invoices: Awaited<ReturnType<typeof fetchInvoicesForExport>>
): Promise<Buffer> {
  return buildExcelWorkbook({
    sheetName: locale === "ar" ? "الفواتير" : "Invoices",
    locale,
    columns: [
      { header: locale === "ar" ? "رقم الفاتورة" : "Invoice #", key: "number", width: 20 },
      { header: locale === "ar" ? "العقد" : "Contract", key: "contract", width: 20 },
      { header: locale === "ar" ? "الحالة" : "Status", key: "status", width: 18 },
      { header: locale === "ar" ? "الإجمالي" : "Total", key: "total", width: 16, numFmt: "#,##0.00" },
      { header: locale === "ar" ? "المدفوع" : "Paid", key: "paid", width: 16, numFmt: "#,##0.00" },
    ],
    rows: invoices.map((inv) => ({
      number: inv.number ?? "Draft",
      contract: inv.contract.number,
      status: inv.status,
      total: Number(inv.totalAmount),
      paid: Number(inv.paidAmount),
    })),
  });
}

export async function createPdfExportJob(
  actor: AuthenticatedContext,
  params: { reportType: string; locale: "ar" | "en" }
) {
  assertAreaAccess(actor, "invoices", "read");

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const job = await tx.exportJob.create({
        data: {
          requestedBy: actor.userId,
          reportType: params.reportType,
          format: ExportFormat.PDF,
          locale: params.locale,
          filters: {},
          status: JobStatus.PENDING,
        },
      });

      await recordAudit(tx, {
        actorId: actor.userId,
        action: "EXPORT_PDF_QUEUED",
        entityType: "ExportJob",
        entityId: job.id,
        ipAddress: actor.ipAddress,
        after: { reportType: params.reportType, locale: params.locale },
      });

      return job;
    }
  );
}

export async function getExportJobForActor(actor: AuthenticatedContext, jobId: string) {
  assertAreaAccess(actor, "invoices", "read");

  const job = await withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => tx.exportJob.findUnique({ where: { id: jobId } })
  );

  if (!job || (!actor.isAdmin && job.requestedBy !== actor.userId)) {
    throw new AppError("NOT_FOUND", "Export job not found.");
  }

  return job;
}

export async function downloadCompletedExport(actor: AuthenticatedContext, jobId: string) {
  const job = await getExportJobForActor(actor, jobId);
  if (job.status !== JobStatus.COMPLETED || !job.storageKey) {
    throw new AppError("CONFLICT", "Export is not ready for download yet.");
  }

  const storageMode = job.storageKey.startsWith("nezam/private/")
    ? "cloudinary"
    : getEnv().STORAGE_MODE;

  const buffer = await readPrivateFile({
    storageKey: job.storageKey,
    storageMode,
  });

  return { job, buffer };
}

export async function processPdfExportJob(exportJobId: string): Promise<boolean> {
  const job = await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
    const existing = await tx.exportJob.findUnique({ where: { id: exportJobId } });
    if (!existing || existing.status === JobStatus.COMPLETED) {
      return null;
    }
    return tx.exportJob.update({
      where: { id: exportJobId },
      data: { status: JobStatus.PROCESSING, error: null },
    });
  });

  if (!job) return false;

  try {
    const requesterScope = await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: job.requestedBy },
        include: { roles: true, contractMemberships: true },
      });
      if (!user) throw new Error("Requester user not found.");
      return {
        userId: user.id,
        isAdmin: user.roles.some((r) => r.role === RoleType.ADMIN),
        clientId: user.clientId,
        contractIds: user.contractMemberships.map((m) => m.contractId),
      };
    });

    const invoices = await fetchInvoicesForExport({
      role: "worker",
      userId: requesterScope.userId,
      isAdmin: requesterScope.isAdmin,
      clientId: requesterScope.clientId,
      contractIds: requesterScope.contractIds,
    });

    const pdf = await buildInvoicesPdfBuffer(job.locale, invoices);
    const stored = await storePrivateFile({
      buffer: pdf,
      fileName: `nezam-invoices-${job.locale}.pdf`,
      mimeType: "application/pdf",
    });

    await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
      await tx.exportJob.update({
        where: { id: job.id },
        data: {
          status: JobStatus.COMPLETED,
          storageKey: stored.storageKey,
          completedAt: new Date(),
          error: null,
        },
      });
    });

    return true;
  } catch (err) {
    await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
      await tx.exportJob.update({
        where: { id: job.id },
        data: {
          status: JobStatus.FAILED,
          error: err instanceof Error ? err.message : "PDF export failed",
          completedAt: new Date(),
        },
      });
    });
    throw err;
  }
}

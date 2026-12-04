import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { createDraftInvoice } from "@/modules/billing/billing.service";

const createSchema = z.object({
  contractId: z.string().uuid(),
  periodStart: z.string().date(),
  periodEnd: z.string().date(),
  lines: z
    .array(
      z.object({
        descriptionEn: z.string().min(1).max(300),
        descriptionAr: z.string().min(1).max(300),
        quantity: z.string().regex(/^\d+(\.\d{1,2})?$/),
        unitPrice: z.string().regex(/^\d+(\.\d{1,2})?$/),
      })
    )
    .min(1),
  violationIds: z.array(z.string().uuid()).optional(),
  idempotencyKey: z.string().max(120).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    assertAreaAccess(ctx, "invoices", "read");
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") ?? 20)));

    const data = await withDbContext(
      { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
      async (tx) => {
        const items = await tx.invoice.findMany({
          where: { archivedAt: null },
          include: { contract: { select: { number: true, titleEn: true, titleAr: true } } },
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        const total = await tx.invoice.count({ where: { archivedAt: null } });
        return { items, total, page, pageSize };
      }
    );
    return ok(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, createSchema);
    return ok(await createDraftInvoice(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { createViolation } from "@/modules/compliance/compliance.service";

const createSchema = z.object({
  contractId: z.string().uuid(),
  clauseId: z.string().uuid(),
  occurredOn: z.string().date(),
  descriptionEn: z.string().min(2).max(1000),
  descriptionAr: z.string().min(2).max(1000),
  unitsCount: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  periodValue: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  submitImmediately: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    assertAreaAccess(ctx, "violations", "read");
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") ?? 20)));

    const data = await withDbContext(
      { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
      async (tx) => {
        const items = await tx.violation.findMany({
          where: { archivedAt: null },
          include: { clause: { select: { code: true, titleEn: true, titleAr: true } }, comments: true },
          orderBy: { occurredOn: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        const total = await tx.violation.count({ where: { archivedAt: null } });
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
    return ok(await createViolation(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

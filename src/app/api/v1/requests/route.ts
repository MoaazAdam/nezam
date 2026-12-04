import { NextRequest } from "next/server";
import { z } from "zod";
import { RequestType } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { createRequest } from "@/modules/requests/requests.service";

const createSchema = z.object({
  contractId: z.string().uuid(),
  type: z.nativeEnum(RequestType),
  unitGroupId: z.string().uuid().nullable().optional(),
  preferredUnitType: z.string().max(60).nullable().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  submitImmediately: z.boolean().optional(),
  idempotencyKey: z.string().max(120).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    assertAreaAccess(ctx, "units_requests", "read");
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") ?? 20)));
    const ownOnly = !ctx.isAdmin && !ctx.roles.includes("SUPERVISOR");

    const data = await withDbContext(
      { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
      async (tx) => {
        const where = {
          archivedAt: null,
          ...(ownOnly ? { requesterId: ctx.userId } : {}),
        };
        const items = await tx.request.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        const total = await tx.request.count({ where });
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
    return ok(await createRequest(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

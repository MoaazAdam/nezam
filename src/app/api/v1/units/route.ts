import { NextRequest } from "next/server";
import { z } from "zod";
import { UnitStatus } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { createUnit, listUnits } from "@/modules/assets/assets.service";

const createSchema = z.object({
  unitGroupId: z.string().uuid(),
  code: z.string().min(1).max(40),
  unitType: z.string().min(1).max(60),
  maxFamilySize: z.number().int().min(1).max(20).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    const sp = req.nextUrl.searchParams;
    const statusParam = sp.get("status");
    const status =
      statusParam && Object.values(UnitStatus).includes(statusParam as UnitStatus)
        ? (statusParam as UnitStatus)
        : undefined;
    return ok(
      await listUnits(ctx, {
        contractId: sp.get("contractId") ?? undefined,
        unitGroupId: sp.get("unitGroupId") ?? undefined,
        status,
        page: Number(sp.get("page") ?? 1),
        pageSize: Number(sp.get("pageSize") ?? 20),
      })
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, createSchema);
    return ok(await createUnit(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

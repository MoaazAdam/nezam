import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { assignPosition, createPosition, listPositions } from "@/modules/hr/hr.service";

const createPosSchema = z.object({
  contractId: z.string().uuid(),
  jobTitleId: z.string().uuid(),
  code: z.string().min(1).max(40),
  titleEn: z.string().min(2).max(200),
  titleAr: z.string().min(2).max(200),
});

const assignSchema = z.object({
  positionId: z.string().uuid(),
  employeeId: z.string().uuid(),
  startDate: z.string().date(),
  isPrimary: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    const sp = req.nextUrl.searchParams;
    return ok(
      await listPositions(ctx, {
        contractId: sp.get("contractId") ?? undefined,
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
    const body = await parseJsonBody(req, createPosSchema);
    return ok(await createPosition(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, assignSchema);
    return ok(await assignPosition(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

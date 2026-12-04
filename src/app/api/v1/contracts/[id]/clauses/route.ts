import { NextRequest } from "next/server";
import { z } from "zod";
import { DeductionRuleType } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { addOrVersionClause } from "@/modules/contracts/contracts.service";

const schema = z.object({
  clauseGroupId: z.string().uuid().optional(),
  code: z.string().min(1).max(40),
  titleEn: z.string().min(2).max(200),
  titleAr: z.string().min(2).max(200),
  descriptionEn: z.string().min(2),
  descriptionAr: z.string().min(2),
  effectiveFrom: z.string().date(),
  effectiveTo: z.string().date().nullable().optional(),
  targetMetric: z.string().min(1).max(120),
  targetValue: z.string().regex(/^\d+(\.\d{1,2})?$/),
  unitOfMeasure: z.string().min(1).max(40),
  deductionRuleType: z.nativeEnum(DeductionRuleType),
  deductionAmount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  deductionCap: z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const { id } = await params;
    const body = await parseJsonBody(req, schema);
    return ok(await addOrVersionClause(ctx, id, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

import { NextRequest } from "next/server";
import { z } from "zod";
import { PaymentMethod } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { recordPayment } from "@/modules/billing/billing.service";

const schema = z.object({
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  paidDate: z.string().date(),
  method: z.nativeEnum(PaymentMethod),
  reference: z.string().max(120).optional(),
  idempotencyKey: z.string().max(120).optional(),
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
    return ok(await recordPayment(ctx, id, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

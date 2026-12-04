import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { issueCreditNote } from "@/modules/billing/billing.service";

const schema = z.object({
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  reason: z.string().min(3).max(400),
  isFullCredit: z.boolean().optional(),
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
    return ok(await issueCreditNote(ctx, id, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

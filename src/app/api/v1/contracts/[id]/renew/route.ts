import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { renewContract } from "@/modules/contracts/contracts.service";

const schema = z.object({
  number: z.string().min(2).max(60),
  startDate: z.string().date(),
  endDate: z.string().date(),
  value: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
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
    return ok(await renewContract(ctx, id, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { respondToUnitOffer } from "@/modules/requests/requests.service";

const schema = z.object({
  accept: z.boolean(),
  handoverChecklist: z.record(z.string(), z.boolean()).optional(),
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
    return ok(await respondToUnitOffer(ctx, id, body.accept, body.handoverChecklist));
  } catch (err) {
    return handleApiError(err);
  }
}

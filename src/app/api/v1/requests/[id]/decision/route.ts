import { NextRequest } from "next/server";
import { z } from "zod";
import { DecisionOutcome } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { decideOnRequest } from "@/modules/requests/requests.service";

const schema = z.object({
  outcome: z.nativeEnum(DecisionOutcome),
  reason: z.string().max(500).optional(),
  supersedesDecisionId: z.string().uuid().optional(),
  manualChecklist: z.record(z.string(), z.boolean()).optional(),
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
    return ok(await decideOnRequest(ctx, id, body));
  } catch (err) {
    return handleApiError(err);
  }
}

import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { offerUnitToWaitlist } from "@/modules/requests/requests.service";

const schema = z.object({
  unitId: z.string().uuid(),
  requestId: z.string().uuid(),
  skipReason: z.string().max(500).optional(),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, schema);
    return ok(await offerUnitToWaitlist(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

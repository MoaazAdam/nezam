import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePendingMfaContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { verifyMfaChallenge } from "@/modules/auth/auth.service";

const verifySchema = z.object({
  code: z.string().min(6).max(16),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requirePendingMfaContext();
    const body = await parseJsonBody(req, verifySchema);
    await verifyMfaChallenge(ctx, body.code);
    return ok({ mfaStatus: "VERIFIED" });
  } catch (err) {
    return handleApiError(err);
  }
}

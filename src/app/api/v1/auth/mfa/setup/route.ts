import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePendingMfaContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { beginMfaSetup, confirmMfaSetup } from "@/modules/auth/auth.service";

const confirmSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requirePendingMfaContext();
    const setup = await beginMfaSetup(ctx);
    return ok(setup);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requirePendingMfaContext();
    const body = await parseJsonBody(req, confirmSchema);
    await confirmMfaSetup(ctx, body.code);
    return ok({ enabled: true, mfaStatus: "VERIFIED" });
  } catch (err) {
    return handleApiError(err);
  }
}

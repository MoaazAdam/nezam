import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { listActiveSessions, revokeSession } from "@/modules/auth/auth.service";

const revokeSchema = z.object({
  sessionId: z.string().uuid(),
});

export async function GET() {
  try {
    const ctx = await requireAuthContext();
    const sessions = await listActiveSessions(ctx);
    return ok({ sessions, currentSessionId: ctx.sessionId });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, revokeSchema);
    await revokeSession(ctx, body.sessionId);
    return ok({ revoked: true });
  } catch (err) {
    return handleApiError(err);
  }
}

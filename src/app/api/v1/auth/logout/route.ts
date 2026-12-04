import { NextRequest } from "next/server";
import { requirePendingMfaContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok } from "@/lib/http";
import { signOutSession } from "@/modules/auth/auth.service";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requirePendingMfaContext();
    await signOutSession(ctx);
    return ok({ signedOut: true });
  } catch (err) {
    return handleApiError(err);
  }
}

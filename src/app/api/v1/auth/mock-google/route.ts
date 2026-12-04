import { NextRequest } from "next/server";
import { z } from "zod";
import { getRequestIp } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { signInWithMockGoogle } from "@/modules/auth/auth.service";

const mockGoogleSchema = z.object({
  email: z.string().email(),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, mockGoogleSchema);
    const ipAddress = await getRequestIp();
    const userAgent = req.headers.get("user-agent");
    const result = await signInWithMockGoogle({
      email: body.email,
      ipAddress,
      userAgent,
    });
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}

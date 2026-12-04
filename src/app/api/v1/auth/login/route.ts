import { NextRequest } from "next/server";
import { z } from "zod";
import { getRequestIp } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { signInWithPassword } from "@/modules/auth/auth.service";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, loginSchema);
    const ipAddress = await getRequestIp();
    const userAgent = req.headers.get("user-agent");
    const result = await signInWithPassword({
      email: body.email,
      password: body.password,
      ipAddress,
      userAgent,
    });
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}

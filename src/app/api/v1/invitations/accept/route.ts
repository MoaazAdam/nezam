import { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { acceptInvitation } from "@/modules/auth/auth.service";

const acceptSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(10).max(128),
  name: z.string().min(2).max(120).optional(),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, acceptSchema);
    const result = await acceptInvitation(body);
    return ok(result, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

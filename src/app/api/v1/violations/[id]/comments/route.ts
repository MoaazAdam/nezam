import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { addViolationComment } from "@/modules/compliance/compliance.service";

const schema = z.object({
  body: z.string().min(2).max(1000),
  isObjection: z.boolean().optional(),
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
    return ok(await addViolationComment(ctx, id, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

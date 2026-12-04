import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { activateContract } from "@/modules/contracts/contracts.service";

const schema = z.object({ version: z.number().int().positive() });

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const { id } = await params;
    const body = await parseJsonBody(req, schema);
    return ok(await activateContract(ctx, id, body.version));
  } catch (err) {
    return handleApiError(err);
  }
}

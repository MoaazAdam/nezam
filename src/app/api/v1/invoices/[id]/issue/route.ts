import { NextRequest } from "next/server";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok } from "@/lib/http";
import { issueInvoice } from "@/modules/billing/billing.service";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const { id } = await params;
    return ok(await issueInvoice(ctx, id));
  } catch (err) {
    return handleApiError(err);
  }
}

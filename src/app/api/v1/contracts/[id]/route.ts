import { NextRequest } from "next/server";
import { requireAuthContext } from "@/lib/auth/context";
import { handleApiError, ok } from "@/lib/http";
import { getContractById } from "@/modules/contracts/contracts.service";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthContext();
    const { id } = await params;
    return ok(await getContractById(ctx, id));
  } catch (err) {
    return handleApiError(err);
  }
}

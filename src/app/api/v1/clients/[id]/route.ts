import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { archiveClient, getClientById, updateClient } from "@/modules/clients/clients.service";

const updateSchema = z.object({
  version: z.number().int().positive(),
  nameEn: z.string().min(2).max(200).optional(),
  nameAr: z.string().min(2).max(200).optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  addressEn: z.string().max(300).nullable().optional(),
  addressAr: z.string().max(300).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthContext();
    const { id } = await params;
    return ok(await getClientById(ctx, id));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const { id } = await params;
    const body = await parseJsonBody(req, updateSchema);
    return ok(await updateClient(ctx, id, body));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const { id } = await params;
    return ok(await archiveClient(ctx, id));
  } catch (err) {
    return handleApiError(err);
  }
}

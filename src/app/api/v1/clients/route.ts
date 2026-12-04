import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { createClient, listClients } from "@/modules/clients/clients.service";

const createClientSchema = z.object({
  nameEn: z.string().min(2).max(200),
  nameAr: z.string().min(2).max(200),
  registrationNumber: z.string().min(2).max(60),
  taxNumber: z.string().min(2).max(60),
  email: z.string().email().nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  addressEn: z.string().max(300).nullable().optional(),
  addressAr: z.string().max(300).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    const sp = req.nextUrl.searchParams;
    const result = await listClients(ctx, {
      search: sp.get("search") ?? undefined,
      page: Number(sp.get("page") ?? 1),
      pageSize: Number(sp.get("pageSize") ?? 20),
    });
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, createClientSchema);
    const result = await createClient(ctx, body);
    return ok(result, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

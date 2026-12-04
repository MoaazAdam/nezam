import { NextRequest } from "next/server";
import { z } from "zod";
import { Locale, RoleType } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { createInvitation } from "@/modules/auth/auth.service";

const createInviteSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(120),
  nameAr: z.string().max(120).optional(),
  roles: z.array(z.nativeEnum(RoleType)).min(1),
  contractIds: z.array(z.string().uuid()).optional(),
  clientId: z.string().uuid().nullable().optional(),
  locale: z.nativeEnum(Locale).optional(),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, createInviteSchema);
    const result = await createInvitation(ctx, body);
    return ok(result, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

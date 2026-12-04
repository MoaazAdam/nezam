import { requireAuthContext } from "@/lib/auth/context";
import { handleApiError, ok } from "@/lib/http";

export async function GET() {
  try {
    const ctx = await requireAuthContext();
    return ok({
      userId: ctx.userId,
      email: ctx.email,
      name: ctx.name,
      nameAr: ctx.nameAr,
      locale: ctx.locale,
      roles: ctx.roles,
      contractIds: ctx.contractIds,
      clientId: ctx.clientId,
      twoFactorEnabled: ctx.twoFactorEnabled,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

import { NextRequest } from "next/server";
import { requireAuthContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { handleApiError, ok } from "@/lib/http";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    assertAreaAccess(ctx, "admin_system", "read");

    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") ?? 25)));
    const entityType = sp.get("entityType") || undefined;
    const action = sp.get("action") || undefined;

    const result = await withDbContext(
      { userId: ctx.userId, isAdmin: true },
      async (tx) => {
        const where = {
          ...(entityType ? { entityType } : {}),
          ...(action ? { action: { contains: action, mode: "insensitive" as const } } : {}),
        };
        const items = await tx.auditLog.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        const total = await tx.auditLog.count({ where });
        return { items, total, page, pageSize };
      }
    );

    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}

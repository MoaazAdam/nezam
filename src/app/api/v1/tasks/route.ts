import { NextRequest } from "next/server";
import { z } from "zod";
import { TaskPriority, TaskType } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { createTask } from "@/modules/tasks/tasks.service";

const createSchema = z.object({
  contractId: z.string().uuid(),
  unitId: z.string().uuid().nullable().optional(),
  type: z.nativeEnum(TaskType),
  priority: z.nativeEnum(TaskPriority).optional(),
  titleEn: z.string().min(2).max(200),
  titleAr: z.string().min(2).max(200),
  description: z.string().min(2).max(2000),
  assigneeId: z.string().uuid().nullable().optional(),
  dueAt: z.string().datetime(),
  recurrenceDays: z.number().int().positive().nullable().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    assertAreaAccess(ctx, "tasks", "read");
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") ?? 20)));
    const ownAssigned =
      !ctx.isAdmin && !ctx.roles.includes("SUPERVISOR") && !ctx.roles.includes("CLIENT");

    const data = await withDbContext(
      { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
      async (tx) => {
        const where = {
          archivedAt: null,
          ...(ownAssigned
            ? { OR: [{ assigneeId: ctx.userId }, { reportedById: ctx.userId }] }
            : {}),
        };
        const items = await tx.task.findMany({
          where,
          orderBy: { dueAt: "asc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        const total = await tx.task.count({ where });
        return { items, total, page, pageSize };
      }
    );
    return ok(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, createSchema);
    return ok(await createTask(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

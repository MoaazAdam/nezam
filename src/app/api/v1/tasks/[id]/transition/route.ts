import { NextRequest } from "next/server";
import { z } from "zod";
import { TaskStatus } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { transitionTask } from "@/modules/tasks/tasks.service";

const schema = z.object({
  toStatus: z.nativeEnum(TaskStatus),
  assigneeId: z.string().uuid().nullable().optional(),
  comment: z.string().max(1000).optional(),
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
    return ok(await transitionTask(ctx, id, body));
  } catch (err) {
    return handleApiError(err);
  }
}

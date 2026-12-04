import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { cancelLeave, requestAndApproveLeave } from "@/modules/hr/absences.service";

const leaveSchema = z.object({
  employeeId: z.string().uuid(),
  leaveTypeId: z.string().uuid(),
  startDate: z.string().date(),
  endDate: z.string().date(),
  reason: z.string().max(400).optional(),
  autoApprove: z.boolean().optional(),
});

const cancelSchema = z.object({ leaveId: z.string().uuid() });

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, leaveSchema);
    return ok(await requestAndApproveLeave(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, cancelSchema);
    return ok(await cancelLeave(ctx, body.leaveId));
  } catch (err) {
    return handleApiError(err);
  }
}

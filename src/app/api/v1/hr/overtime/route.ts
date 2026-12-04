import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { recordApprovedOvertime } from "@/modules/hr/absences.service";

const overtimeSchema = z.object({
  employeeId: z.string().uuid(),
  workDate: z.string().date(),
  approvedHours: z.number().positive().max(24),
  paidEligibleHours: z.number().min(0).max(24),
  reason: z.string().min(3).max(400),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, overtimeSchema);
    return ok(await recordApprovedOvertime(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

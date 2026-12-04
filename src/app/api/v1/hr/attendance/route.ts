import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { recordAttendance } from "@/modules/hr/attendance.service";

const attendanceSchema = z.object({
  employeeId: z.string().uuid(),
  workDate: z.string().date(),
  action: z.enum(["check_in", "check_out", "correct"]),
  timestamp: z.string().datetime().optional(),
  correctionReason: z.string().max(400).optional(),
  overrideLeave: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, attendanceSchema);
    return ok(await recordAttendance(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

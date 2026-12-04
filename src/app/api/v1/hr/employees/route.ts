import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { createEmployee, listEmployees } from "@/modules/hr/hr.service";

const createEmpSchema = z.object({
  userId: z.string().uuid(),
  contractId: z.string().uuid(),
  employeeNumber: z.string().min(2).max(40),
  fullNameEn: z.string().min(2).max(200),
  fullNameAr: z.string().min(2).max(200),
  nationalId: z.string().min(6).max(30),
  bankDetails: z.string().max(200).nullable().optional(),
  birthDate: z.string().date(),
  hireDate: z.string().date(),
  familySize: z.number().int().min(1).max(20).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    const sp = req.nextUrl.searchParams;
    return ok(
      await listEmployees(ctx, {
        contractId: sp.get("contractId") ?? undefined,
        search: sp.get("search") ?? undefined,
        page: Number(sp.get("page") ?? 1),
        pageSize: Number(sp.get("pageSize") ?? 20),
      })
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const body = await parseJsonBody(req, createEmpSchema);
    return ok(await createEmployee(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

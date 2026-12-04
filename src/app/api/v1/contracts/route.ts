import { NextRequest } from "next/server";
import { z } from "zod";
import { BillingCycle, ContractStatus } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { assertSameOrigin, handleApiError, ok, parseJsonBody } from "@/lib/http";
import { createContract, listContracts } from "@/modules/contracts/contracts.service";

const createSchema = z.object({
  clientId: z.string().uuid(),
  number: z.string().min(2).max(60),
  titleEn: z.string().min(2).max(200),
  titleAr: z.string().min(2).max(200),
  startDate: z.string().date(),
  endDate: z.string().date(),
  value: z.string().regex(/^\d+(\.\d{1,2})?$/),
  billingCycle: z.nativeEnum(BillingCycle).optional(),
  vatRate: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuthContext();
    const sp = req.nextUrl.searchParams;
    const statusParam = sp.get("status");
    const status =
      statusParam && Object.values(ContractStatus).includes(statusParam as ContractStatus)
        ? (statusParam as ContractStatus)
        : undefined;

    return ok(
      await listContracts(ctx, {
        search: sp.get("search") ?? undefined,
        status,
        clientId: sp.get("clientId") ?? undefined,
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
    const body = await parseJsonBody(req, createSchema);
    return ok(await createContract(ctx, body), 201);
  } catch (err) {
    return handleApiError(err);
  }
}

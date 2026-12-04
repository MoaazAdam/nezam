import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/context";
import { handleApiError } from "@/lib/http";
import { downloadCompletedExport } from "@/modules/exports/exports.service";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthContext();
    const { id } = await params;
    const { job, buffer } = await downloadCompletedExport(ctx, id);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="nezam-invoices-${job.locale}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

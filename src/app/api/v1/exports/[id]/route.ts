import { NextRequest } from "next/server";
import { JobStatus } from "@/generated/prisma/client";
import { requireAuthContext } from "@/lib/auth/context";
import { handleApiError, ok } from "@/lib/http";
import { getExportJobForActor } from "@/modules/exports/exports.service";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthContext();
    const { id } = await params;
    const job = await getExportJobForActor(ctx, id);

    return ok({
      id: job.id,
      status: job.status,
      error: job.error,
      createdAt: job.createdAt,
      completedAt: job.completedAt,
      downloadUrl:
        job.status === JobStatus.COMPLETED ? `/api/v1/exports/${job.id}/download` : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

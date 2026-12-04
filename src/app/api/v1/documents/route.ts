import { NextRequest } from "next/server";
import { requireAuthContext } from "@/lib/auth/context";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, handleApiError, ok } from "@/lib/http";
import { uploadDocument } from "@/modules/documents/documents.service";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ctx = await requireAuthContext();
    const form = await req.formData();

    const file = form.get("file");
    const entityType = form.get("entityType");
    const entityId = form.get("entityId");
    const contractId = form.get("contractId");
    const clientId = form.get("clientId");

    if (!(file instanceof File) || typeof entityType !== "string" || typeof entityId !== "string") {
      throw new AppError("VALIDATION_ERROR", "file, entityType, and entityId are required.");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const doc = await uploadDocument(ctx, {
      clientId: typeof clientId === "string" && clientId ? clientId : null,
      contractId: typeof contractId === "string" && contractId ? contractId : null,
      entityType,
      entityId,
      fileName: file.name,
      buffer,
    });

    return ok(doc, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

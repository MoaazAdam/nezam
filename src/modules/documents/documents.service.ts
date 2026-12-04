import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess, assertContractScope } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import {
  readPrivateFile,
  storePrivateFile,
  validateUploadBuffer,
} from "@/lib/storage/storage";
import { recordAudit } from "@/modules/audit/audit.service";

export async function uploadDocument(
  actor: AuthenticatedContext,
  input: {
    clientId?: string | null;
    contractId?: string | null;
    entityType: string;
    entityId: string;
    fileName: string;
    buffer: Buffer;
  }
) {
  if (input.contractId) {
    assertContractScope(actor, input.contractId);
  } else if (!actor.isAdmin) {
    throw new AppError("NOT_FOUND", "Resource not found.");
  }

  const { mimeType, checksumSha256 } = validateUploadBuffer(input.buffer);
  const stored = await storePrivateFile({
    buffer: input.buffer,
    fileName: input.fileName,
    mimeType,
  });

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const doc = await tx.document.create({
        data: {
          clientId: input.clientId ?? null,
          contractId: input.contractId ?? null,
          entityType: input.entityType,
          entityId: input.entityId,
          fileName: input.fileName,
          mimeType,
          sizeBytes: input.buffer.length,
          storageKey: stored.storageKey,
          storageMode: stored.storageMode,
          checksumSha256,
          uploadedById: actor.userId,
        },
      });

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: input.contractId ?? null,
        action: "DOCUMENT_UPLOADED",
        entityType: "Document",
        entityId: doc.id,
        ipAddress: actor.ipAddress,
        after: { fileName: doc.fileName, mimeType, sizeBytes: doc.sizeBytes },
      });

      return doc;
    }
  );
}

export async function downloadDocument(actor: AuthenticatedContext, documentId: string) {
  assertAreaAccess(actor, "clients_contracts", "read");

  const doc = await withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const found = await tx.document.findFirst({
        where: { id: documentId, archivedAt: null },
      });
      if (!found) {
        throw new AppError("NOT_FOUND", "Document not found.");
      }

      await recordAudit(tx, {
        actorId: actor.userId,
        contractId: found.contractId,
        action: "FILE_DOWNLOADED",
        entityType: "Document",
        entityId: found.id,
        ipAddress: actor.ipAddress,
        after: { fileName: found.fileName },
      });

      return found;
    }
  );

  const buffer = await readPrivateFile({
    storageKey: doc.storageKey,
    storageMode: doc.storageMode,
  });

  return { doc, buffer };
}

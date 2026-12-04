import { Prisma } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";

export async function listClients(
  actor: AuthenticatedContext,
  params: { search?: string; page?: number; pageSize?: number }
) {
  assertAreaAccess(actor, "clients_contracts", "read");

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
  const search = params.search?.trim();

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const where: Prisma.ClientWhereInput = {
        archivedAt: null,
        ...(search
          ? {
              OR: [
                { nameEn: { contains: search, mode: "insensitive" } },
                { nameAr: { contains: search, mode: "insensitive" } },
                { registrationNumber: { contains: search, mode: "insensitive" } },
                { taxNumber: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      };

      const items = await tx.client.findMany({
        where,
        include: {
          _count: { select: { contracts: true, contacts: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const total = await tx.client.count({ where });

      return { items, total, page, pageSize };
    }
  );
}

export async function getClientById(actor: AuthenticatedContext, clientId: string) {
  assertAreaAccess(actor, "clients_contracts", "read");

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const client = await tx.client.findFirst({
        where: { id: clientId, archivedAt: null },
        include: {
          contacts: { where: { archivedAt: null } },
          contracts: { where: { archivedAt: null }, orderBy: { startDate: "desc" } },
          documents: { where: { archivedAt: null } },
        },
      });
      if (!client) {
        throw new AppError("NOT_FOUND", "Client not found.");
      }
      return client;
    }
  );
}

export async function createClient(
  actor: AuthenticatedContext,
  input: {
    nameEn: string;
    nameAr: string;
    registrationNumber: string;
    taxNumber: string;
    email?: string | null;
    phone?: string | null;
    addressEn?: string | null;
    addressAr?: string | null;
    notes?: string | null;
  }
) {
  assertAreaAccess(actor, "clients_contracts", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const dup = await tx.client.findFirst({
      where: {
        OR: [
          { registrationNumber: input.registrationNumber },
          { taxNumber: input.taxNumber },
        ],
      },
    });
    if (dup) {
      throw new AppError(
        "DUPLICATE_RECORD",
        "BR-01: A client with this registration or tax number already exists."
      );
    }

    const similar = await tx.client.findFirst({
      where: {
        archivedAt: null,
        OR: [
          { nameEn: { equals: input.nameEn.trim(), mode: "insensitive" } },
          { nameAr: { equals: input.nameAr.trim(), mode: "insensitive" } },
        ],
      },
      select: { id: true, nameEn: true, nameAr: true },
    });

    const created = await tx.client.create({
      data: {
        nameEn: input.nameEn.trim(),
        nameAr: input.nameAr.trim(),
        registrationNumber: input.registrationNumber.trim(),
        taxNumber: input.taxNumber.trim(),
        email: input.email ?? null,
        phone: input.phone ?? null,
        addressEn: input.addressEn ?? null,
        addressAr: input.addressAr ?? null,
        notes: input.notes ?? null,
      },
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "CLIENT_CREATED",
      entityType: "Client",
      entityId: created.id,
      ipAddress: actor.ipAddress,
      after: created,
    });

    return {
      client: created,
      similarNameWarning: similar ? `BR-01: Similar client name exists (${similar.nameEn}).` : null,
    };
  });
}

export async function updateClient(
  actor: AuthenticatedContext,
  clientId: string,
  input: {
    version: number;
    nameEn?: string;
    nameAr?: string;
    email?: string | null;
    phone?: string | null;
    addressEn?: string | null;
    addressAr?: string | null;
    notes?: string | null;
  }
) {
  assertAreaAccess(actor, "clients_contracts", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const existing = await tx.client.findFirst({ where: { id: clientId, archivedAt: null } });
    if (!existing) {
      throw new AppError("NOT_FOUND", "Client not found.");
    }

    const updatedCount = await tx.client.updateMany({
      where: { id: clientId, version: input.version, archivedAt: null },
      data: {
        ...(input.nameEn !== undefined ? { nameEn: input.nameEn.trim() } : {}),
        ...(input.nameAr !== undefined ? { nameAr: input.nameAr.trim() } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.addressEn !== undefined ? { addressEn: input.addressEn } : {}),
        ...(input.addressAr !== undefined ? { addressAr: input.addressAr } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        version: { increment: 1 },
      },
    });

    if (updatedCount.count === 0) {
      throw new AppError("STALE_VERSION", "BR-03: Client was modified by another user.");
    }

    const updated = await tx.client.findUniqueOrThrow({ where: { id: clientId } });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "CLIENT_UPDATED",
      entityType: "Client",
      entityId: clientId,
      ipAddress: actor.ipAddress,
      before: existing,
      after: updated,
    });

    return updated;
  });
}

export async function archiveClient(actor: AuthenticatedContext, clientId: string) {
  assertAreaAccess(actor, "clients_contracts", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const existing = await tx.client.findFirst({ where: { id: clientId, archivedAt: null } });
    if (!existing) throw new AppError("NOT_FOUND", "Client not found.");

    const activeContracts = await tx.contract.count({
      where: { clientId, status: "ACTIVE", archivedAt: null },
    });
    if (activeContracts > 0) {
      throw new AppError(
        "BUSINESS_RULE_VIOLATION",
        "BR-25: Cannot archive client with active contracts."
      );
    }

    const archived = await tx.client.update({
      where: { id: clientId },
      data: { archivedAt: new Date(), archivedById: actor.userId },
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "CLIENT_ARCHIVED",
      entityType: "Client",
      entityId: clientId,
      ipAddress: actor.ipAddress,
      before: { archivedAt: null },
      after: { archivedAt: archived.archivedAt },
    });

    return archived;
  });
}

import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DeductionRuleType, MfaStatus, RoleType } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { createClient, listClients, updateClient } from "@/modules/clients/clients.service";
import {
  activateContract,
  addOrVersionClause,
  createContract,
  getContractById,
  renewContract,
} from "@/modules/contracts/contracts.service";
import { downloadDocument, uploadDocument } from "@/modules/documents/documents.service";

process.env.DATABASE_URL_APP = process.env.TEST_DATABASE_URL_APP ?? process.env.DATABASE_URL_APP;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

let ownerClient: PrismaClient;

const adminId = "20000000-0000-4000-8000-000000000001";
const supAId = "20000000-0000-4000-8000-000000000002";

const adminCtx: AuthenticatedContext = {
  sessionId: "s-admin",
  userId: adminId,
  email: "admin-c@example.com",
  name: "Admin",
  nameAr: null,
  locale: "ar",
  twoFactorEnabled: true,
  mfaStatus: MfaStatus.VERIFIED,
  roles: [RoleType.ADMIN],
  contractIds: [],
  clientId: null,
  isAdmin: true,
  ipAddress: "127.0.0.1",
};

describe("Phase 3: Clients, Contracts, Clauses, Documents (BR-01, BR-03, BR-17, BR-27, Isolation)", () => {
  beforeAll(async () => {
    ownerClient = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });
    await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true), set_config('app.system_job', 'true', true)`;
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE audit_logs, documents, contract_clauses, contracts, client_contacts, clients, users CASCADE
      `);
      await tx.user.createMany({
        data: [
          { id: adminId, name: "Admin", email: "admin-c@example.com", status: "ACTIVE", emailVerified: true },
          { id: supAId, name: "Sup A", email: "sup-a-c@example.com", status: "ACTIVE", emailVerified: true },
        ],
      });
    });
  });

  afterAll(async () => {
    await ownerClient?.$disconnect();
  });

  it("BR-01 & BR-03: rejects duplicate reg/tax, warns on similar name, rejects stale version", async () => {
    const res1 = await createClient(adminCtx, {
      nameEn: "Nile Logistics",
      nameAr: "النيل للخدمات",
      registrationNumber: "REG-901",
      taxNumber: "TAX-901",
    });
    expect(res1.similarNameWarning).toBeNull();

    // Duplicate registrationNumber
    await expect(
      createClient(adminCtx, {
        nameEn: "Other Corp",
        nameAr: "أخرى",
        registrationNumber: "REG-901",
        taxNumber: "TAX-902",
      })
    ).rejects.toThrow(/BR-01/);

    // Similar name warning
    const res2 = await createClient(adminCtx, {
      nameEn: "Nile Logistics",
      nameAr: "النيل للخدمات اللوجستية",
      registrationNumber: "REG-902",
      taxNumber: "TAX-903",
    });
    expect(res2.similarNameWarning).toMatch(/BR-01/);

    // Optimistic locking BR-03
    const updated = await updateClient(adminCtx, res1.client.id, {
      version: res1.client.version,
      phone: "+201000000000",
    });
    expect(updated.version).toBe(2);

    await expect(
      updateClient(adminCtx, res1.client.id, {
        version: 1, // stale!
        phone: "+201000000001",
      })
    ).rejects.toThrow(/BR-03/);
  });

  it("BR-17 & clause versioning & contract isolation: enforces activation guard, versions clauses, and isolates Contract B", async () => {
    const { client: c1 } = await createClient(adminCtx, {
      nameEn: "Delta Co",
      nameAr: "شركة دلتا",
      registrationNumber: "REG-C1",
      taxNumber: "TAX-C1",
    });
    const { client: c2 } = await createClient(adminCtx, {
      nameEn: "Omega Co",
      nameAr: "شركة أوميجا",
      registrationNumber: "REG-C2",
      taxNumber: "TAX-C2",
    });

    const contractA = await createContract(adminCtx, {
      clientId: c1.id,
      number: "CTR-A-100",
      titleEn: "Facility A",
      titleAr: "مرفق أ",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      value: "120000.00",
    });
    const contractB = await createContract(adminCtx, {
      clientId: c2.id,
      number: "CTR-B-200",
      titleEn: "Facility B",
      titleAr: "مرفق ب",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      value: "240000.00",
    });

    // BR-17: cannot activate without at least one clause
    await expect(activateContract(adminCtx, contractA.id, contractA.version)).rejects.toThrow(/BR-17/);

    const clause1 = await addOrVersionClause(adminCtx, contractA.id, {
      code: "SLA-01",
      titleEn: "Staffing",
      titleAr: "توفير الكوادر",
      descriptionEn: "100% staffing",
      descriptionAr: "تغطية كاملة",
      effectiveFrom: "2026-01-01",
      targetMetric: "Fill Rate",
      targetValue: "100",
      unitOfMeasure: "%",
      deductionRuleType: DeductionRuleType.PER_VACANT_POSITION_DAY,
      deductionAmount: "500.00",
    });

    await activateContract(adminCtx, contractA.id, contractA.version);

    // Versioning clause on active contract preserves v1
    const clause2 = await addOrVersionClause(adminCtx, contractA.id, {
      clauseGroupId: clause1.clauseGroupId,
      code: "SLA-01",
      titleEn: "Staffing Updated",
      titleAr: "توفير الكوادر المحدث",
      descriptionEn: "Updated SLA",
      descriptionAr: "تحديث البند",
      effectiveFrom: "2026-06-01",
      targetMetric: "Fill Rate",
      targetValue: "98",
      unitOfMeasure: "%",
      deductionRuleType: DeductionRuleType.PER_VACANT_POSITION_DAY,
      deductionAmount: "600.00",
    });
    expect(clause2.versionNumber).toBe(2);

    // Renewal links to previous contract
    const renewed = await renewContract(adminCtx, contractA.id, {
      number: "CTR-A-101",
      startDate: "2027-01-01",
      endDate: "2027-12-31",
    });
    expect(renewed.renewedFromId).toBe(contractA.id);

    // BR-27: Upload validation (reject fake PDF bytes, accept valid PDF)
    await expect(
      uploadDocument(adminCtx, {
        contractId: contractB.id,
        entityType: "Contract",
        entityId: contractB.id,
        fileName: "spoof.pdf",
        buffer: Buffer.from("NOT_A_REAL_PDF_FILE_CONTENT"),
      })
    ).rejects.toThrow(/BR-27/);

    const validPdf = Buffer.from("%PDF-1.4\n%fake-pdf-body-for-test");
    const docB = await uploadDocument(adminCtx, {
      contractId: contractB.id,
      entityType: "Contract",
      entityId: contractB.id,
      fileName: "contract-b.pdf",
      buffer: validPdf,
    });

    // Isolation: Supervisor assigned ONLY to Contract A cannot read Contract B or download Doc B
    const supACtx: AuthenticatedContext = {
      ...adminCtx,
      userId: supAId,
      roles: [RoleType.SUPERVISOR],
      contractIds: [contractA.id],
      isAdmin: false,
    };

    const clientsVisible = await listClients(supACtx, {});
    expect(clientsVisible.items.map((x) => x.id)).toContain(c1.id);
    expect(clientsVisible.items.map((x) => x.id)).not.toContain(c2.id);

    await expect(getContractById(supACtx, contractB.id)).rejects.toThrow(/not found/i);
    await expect(downloadDocument(supACtx, docB.id)).rejects.toThrow(/not found/i);
  });
});

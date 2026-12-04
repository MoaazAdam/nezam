import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const ownerUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL!;
const appUrl = process.env.TEST_DATABASE_URL_APP ?? process.env.DATABASE_URL_APP!;

let ownerClient: PrismaClient;
let appClient: PrismaClient;
let appPool: pg.Pool;

const ids = {
  clientA: "11111111-1111-4111-8111-111111111111",
  clientB: "22222222-2222-4222-8222-222222222222",
  contractA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  contractB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  userA: "33333333-3333-4333-8333-333333333333",
  userB: "44444444-4444-4444-8444-444444444444",
  jobTitle: "55555555-5555-4555-8555-555555555555",
  posA1: "66666666-6666-4666-8666-666666666661",
  posA2: "66666666-6666-4666-8666-666666666662",
  empA1: "77777777-7777-4777-8777-777777777771",
  empA2: "77777777-7777-4777-8777-777777777772",
  groupA: "88888888-8888-4888-8888-888888888888",
  unitA1: "99999999-9999-4999-8999-999999999991",
  unitA2: "99999999-9999-4999-8999-999999999992",
};

async function withTestOwnerContext<T>(
  fn: (tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]) => Promise<T>
): Promise<T> {
  return ownerClient.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.is_admin', 'true', true),
        set_config('app.system_job', 'true', true)
    `;
    return fn(tx);
  });
}

async function withTestAppContext<T>(
  ctx: { userId?: string; isAdmin?: boolean; clientId?: string; contractIds?: string[] },
  fn: (tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]) => Promise<T>
): Promise<T> {
  return appClient.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.user_id', ${ctx.userId ?? ""}, true),
        set_config('app.is_admin', ${ctx.isAdmin ? "true" : "false"}, true),
        set_config('app.client_id', ${ctx.clientId ?? ""}, true),
        set_config('app.contract_ids', ${(ctx.contractIds ?? []).join(",")}, true),
        set_config('app.system_job', 'false', true)
    `;
    return fn(tx);
  });
}

describe("Phase 1: PostgreSQL RLS, append-only audit_logs, and exclusion constraints", () => {
  beforeAll(async () => {
    ownerClient = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl }) });
    appClient = new PrismaClient({ adapter: new PrismaPg({ connectionString: appUrl }) });
    appPool = new pg.Pool({ connectionString: appUrl });

    // Clean test tables in reverse dependency order
    await ownerClient.$executeRawUnsafe(`
      TRUNCATE TABLE
        audit_logs, invoices, requests, allocations, units, unit_groups,
        employee_absence_periods, position_assignments, employees, positions,
        job_titles, contracts, clients, users
      CASCADE
    `);

    await withTestOwnerContext(async (tx) => {
      await tx.user.createMany({
        data: [
          { id: ids.userA, name: "Supervisor A", email: "sup-a@example.com", status: "ACTIVE" },
          { id: ids.userB, name: "Resident B", email: "res-b@example.com", status: "ACTIVE" },
        ],
      });

      await tx.client.createMany({
        data: [
          {
            id: ids.clientA,
            nameEn: "Alpha Corp",
            nameAr: "شركة ألفا",
            registrationNumber: "REG-TEST-A",
            taxNumber: "TAX-TEST-A",
          },
          {
            id: ids.clientB,
            nameEn: "Beta Corp",
            nameAr: "شركة بيتا",
            registrationNumber: "REG-TEST-B",
            taxNumber: "TAX-TEST-B",
          },
        ],
      });

      await tx.contract.createMany({
        data: [
          {
            id: ids.contractA,
            clientId: ids.clientA,
            number: "CTR-TEST-A",
            titleEn: "Contract A",
            titleAr: "عقد أ",
            status: "ACTIVE",
            startDate: new Date("2026-01-01"),
            endDate: new Date("2026-12-31"),
            value: "100000.00",
          },
          {
            id: ids.contractB,
            clientId: ids.clientB,
            number: "CTR-TEST-B",
            titleEn: "Contract B",
            titleAr: "عقد ب",
            status: "ACTIVE",
            startDate: new Date("2026-01-01"),
            endDate: new Date("2026-12-31"),
            value: "200000.00",
          },
        ],
      });

      await tx.jobTitle.create({
        data: { id: ids.jobTitle, code: "JT-ENG", titleEn: "Engineer", titleAr: "مهندس", grade: 3 },
      });

      await tx.position.createMany({
        data: [
          {
            id: ids.posA1,
            contractId: ids.contractA,
            jobTitleId: ids.jobTitle,
            code: "POS-A1",
            titleEn: "Site Engineer 1",
            titleAr: "مهندس موقع 1",
          },
          {
            id: ids.posA2,
            contractId: ids.contractA,
            jobTitleId: ids.jobTitle,
            code: "POS-A2",
            titleEn: "Site Engineer 2",
            titleAr: "مهندس موقع 2",
          },
        ],
      });

      await tx.employee.createMany({
        data: [
          {
            id: ids.empA1,
            userId: ids.userA,
            contractId: ids.contractA,
            employeeNumber: "EMP-T1",
            fullNameEn: "Tariq Test",
            fullNameAr: "طارق تجريبي",
            nationalIdEncrypted: "enc-1",
            nationalIdHmac: "hmac-1",
            birthDate: new Date("1990-01-01"),
            hireDate: new Date("2020-01-01"),
            expectedRetirementDate: new Date("2050-01-01"),
          },
          {
            id: ids.empA2,
            userId: ids.userB,
            contractId: ids.contractA,
            employeeNumber: "EMP-T2",
            fullNameEn: "Salma Test",
            fullNameAr: "سلمى تجريبي",
            nationalIdEncrypted: "enc-2",
            nationalIdHmac: "hmac-2",
            birthDate: new Date("1992-01-01"),
            hireDate: new Date("2021-01-01"),
            expectedRetirementDate: new Date("2052-01-01"),
          },
        ],
      });

      await tx.unitGroup.create({
        data: {
          id: ids.groupA,
          contractId: ids.contractA,
          code: "GRP-A",
          nameEn: "Compound A",
          nameAr: "مجمع أ",
        },
      });

      await tx.unit.createMany({
        data: [
          {
            id: ids.unitA1,
            contractId: ids.contractA,
            unitGroupId: ids.groupA,
            code: "U-101",
            unitType: "2BR",
          },
          {
            id: ids.unitA2,
            contractId: ids.contractA,
            unitGroupId: ids.groupA,
            code: "U-102",
            unitType: "2BR",
          },
        ],
      });
    });
  });

  afterAll(async () => {
    await ownerClient?.$disconnect();
    await appClient?.$disconnect();
    await appPool?.end();
  });

  it("enforces FORCE ROW LEVEL SECURITY under nezam_app role", async () => {
    const visible = await withTestAppContext({ contractIds: [ids.contractA] }, async (tx) => {
      return tx.contract.findMany({ orderBy: { number: "asc" } });
    });

    expect(visible).toHaveLength(1);
    expect(visible[0]?.id).toBe(ids.contractA);

    const directB = await withTestAppContext({ contractIds: [ids.contractA] }, async (tx) => {
      return tx.contract.findUnique({ where: { id: ids.contractB } });
    });
    expect(directB).toBeNull();

    // Admin sees both contracts
    const adminVisible = await withTestAppContext({ isAdmin: true }, async (tx) => {
      return tx.contract.count();
    });
    expect(adminVisible).toBe(2);
  });

  it("forbids UPDATE and DELETE on audit_logs for nezam_app", async () => {
    const inserted = await withTestAppContext({ isAdmin: true }, async (tx) => {
      return tx.auditLog.create({
        data: {
          action: "TEST_EVENT",
          entityType: "Contract",
          entityId: ids.contractA,
        },
      });
    });

    await expect(
      appPool.query(`UPDATE audit_logs SET action = 'TAMPERED' WHERE id = $1`, [inserted.id])
    ).rejects.toThrow(/permission denied/i);

    await expect(
      appPool.query(`DELETE FROM audit_logs WHERE id = $1`, [inserted.id])
    ).rejects.toThrow(/permission denied/i);
  });

  it("enforces non-overlapping active PositionAssignments per position and primary employee", async () => {
    await withTestOwnerContext((tx) =>
      tx.positionAssignment.create({
        data: {
          contractId: ids.contractA,
          positionId: ids.posA1,
          employeeId: ids.empA1,
          isPrimary: true,
          status: "ACTIVE",
          startDate: new Date("2026-01-01"),
        },
      })
    );

    // Overlap on same position
    await expect(
      withTestOwnerContext((tx) =>
        tx.positionAssignment.create({
          data: {
            contractId: ids.contractA,
            positionId: ids.posA1,
            employeeId: ids.empA2,
            isPrimary: true,
            status: "ACTIVE",
            startDate: new Date("2026-02-01"),
          },
        })
      )
    ).rejects.toThrow();

    // Overlap on same employee primary position
    await expect(
      withTestOwnerContext((tx) =>
        tx.positionAssignment.create({
          data: {
            contractId: ids.contractA,
            positionId: ids.posA2,
            employeeId: ids.empA1,
            isPrimary: true,
            status: "ACTIVE",
            startDate: new Date("2026-02-01"),
          },
        })
      )
    ).rejects.toThrow();
  });

  it("enforces non-overlapping active Allocations per unit and resident", async () => {
    await withTestOwnerContext((tx) =>
      tx.allocation.create({
        data: {
          contractId: ids.contractA,
          unitId: ids.unitA1,
          residentUserId: ids.userA,
          status: "ACTIVE",
          startDate: new Date("2026-01-01"),
        },
      })
    );

    // Same unit overlapping
    await expect(
      withTestOwnerContext((tx) =>
        tx.allocation.create({
          data: {
            contractId: ids.contractA,
            unitId: ids.unitA1,
            residentUserId: ids.userB,
            status: "ACTIVE",
            startDate: new Date("2026-02-01"),
          },
        })
      )
    ).rejects.toThrow();

    // Same resident overlapping
    await expect(
      withTestOwnerContext((tx) =>
        tx.allocation.create({
          data: {
            contractId: ids.contractA,
            unitId: ids.unitA2,
            residentUserId: ids.userA,
            status: "ACTIVE",
            startDate: new Date("2026-02-01"),
          },
        })
      )
    ).rejects.toThrow();
  });

  it("enforces non-overlapping approved absence periods (Leave vs Secondment) per employee", async () => {
    await withTestOwnerContext((tx) =>
      tx.employeeAbsencePeriod.create({
        data: {
          contractId: ids.contractA,
          employeeId: ids.empA1,
          sourceType: "LEAVE",
          sourceId: "aaaaaaaa-1111-4111-8111-111111111111",
          startDate: new Date("2026-03-10"),
          endDate: new Date("2026-03-15"),
        },
      })
    );

    await expect(
      withTestOwnerContext((tx) =>
        tx.employeeAbsencePeriod.create({
          data: {
            contractId: ids.contractA,
            employeeId: ids.empA1,
            sourceType: "SECONDMENT",
            sourceId: "bbbbbbbb-2222-4222-8222-222222222222",
            startDate: new Date("2026-03-15"),
            endDate: new Date("2026-03-20"),
          },
        })
      )
    ).rejects.toThrow();
  });

  it("enforces one open request per person, unit group, and type, and one non-cancelled invoice per period", async () => {
    await withTestOwnerContext((tx) =>
      tx.request.create({
        data: {
          contractId: ids.contractA,
          requesterId: ids.userB,
          unitGroupId: ids.groupA,
          type: "UNIT_APPLICATION",
          status: "SUBMITTED",
          payload: {},
        },
      })
    );

    await expect(
      withTestOwnerContext((tx) =>
        tx.request.create({
          data: {
            contractId: ids.contractA,
            requesterId: ids.userB,
            unitGroupId: ids.groupA,
            type: "UNIT_APPLICATION",
            status: "DRAFT",
            payload: {},
          },
        })
      )
    ).rejects.toThrow();

    await withTestOwnerContext((tx) =>
      tx.invoice.create({
        data: {
          contractId: ids.contractA,
          status: "DRAFT",
          periodStart: new Date("2026-01-01"),
          periodEnd: new Date("2026-01-31"),
        },
      })
    );

    await expect(
      withTestOwnerContext((tx) =>
        tx.invoice.create({
          data: {
            contractId: ids.contractA,
            status: "ISSUED",
            number: "INV-2026-0001",
            periodStart: new Date("2026-01-01"),
            periodEnd: new Date("2026-01-31"),
          },
        })
      )
    ).rejects.toThrow();
  });
});

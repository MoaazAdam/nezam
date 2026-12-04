import "dotenv/config";
import crypto from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  AllocationStatus,
  AssignmentStatus,
  BillingCycle,
  ContractStatus,
  DeductionRuleType,
  InvoiceStatus,
  Locale,
  PaymentMethod,
  PrismaClient,
  RequestStatus,
  RequestType,
  RoleType,
  TaskPriority,
  TaskStatus,
  TaskType,
  UnitReadiness,
  UnitStatus,
  UserStatus,
  ViolationStatus,
} from "../src/generated/prisma/client";
import { computeBlindIndex, encryptField } from "../src/lib/crypto/fields";
import { hashPassword } from "../src/modules/auth/password";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

export const DEMO_ADMIN_TOTP_SECRET = "JBSWY3DPEHPK3PXP";
export const DEMO_SUPERVISOR_TOTP_SECRET = "KRSXG5CTMVRXEZLU";
export const DEMO_PASSWORD = "NezamDemo#2026";

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 86_400_000);
}

async function main() {
  const now = new Date();
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.is_admin', 'true', true),
        set_config('app.system_job', 'true', true)
    `;

    const existing = await tx.user.findUnique({ where: { email: "admin@example.com" } });
    if (existing) {
      console.log("Demo data already seeded (idempotent skip).");
      return;
    }

    // 1. Clients (4 fictional clients)
    const clientsData = [
      { id: "c0000000-0000-4000-8000-000000000001", nameEn: "Nile Horizon Developments", nameAr: "آفاق النيل للتطوير", reg: "REG-DEMO-1001", tax: "TAX-DEMO-1001" },
      { id: "c0000000-0000-4000-8000-000000000002", nameEn: "Delta Energy Services", nameAr: "دلتا لخدمات الطاقة", reg: "REG-DEMO-1002", tax: "TAX-DEMO-1002" },
      { id: "c0000000-0000-4000-8000-000000000003", nameEn: "Red Sea Ports Logistics", nameAr: "لوجستيات موانئ البحر الأحمر", reg: "REG-DEMO-1003", tax: "TAX-DEMO-1003" },
      { id: "c0000000-0000-4000-8000-000000000004", nameEn: "Oasis Medical Complex", nameAr: "مجمع الواحة الطبي", reg: "REG-DEMO-1004", tax: "TAX-DEMO-1004" },
    ];

    for (const c of clientsData) {
      await tx.client.create({
        data: {
          id: c.id,
          nameEn: c.nameEn,
          nameAr: c.nameAr,
          registrationNumber: c.reg,
          taxNumber: c.tax,
          email: `contact-${c.reg.toLowerCase()}@example.com`,
          phone: "+201000000000",
        },
      });
    }

    // 2. Core Demo Users (Admin, 2 Supervisors, Client)
    const coreUsers = [
      { id: "d0000000-0000-4000-8000-000000000001", email: "admin@example.com", name: "Nadia Mansour (Admin)", nameAr: "نادية منصور (الإدارة)", role: RoleType.ADMIN, totp: DEMO_ADMIN_TOTP_SECRET, clientId: null },
      { id: "d0000000-0000-4000-8000-000000000002", email: "supervisor1@example.com", name: "Karim Hassan (Supervisor 1)", nameAr: "كريم حسن (مشرف 1)", role: RoleType.SUPERVISOR, totp: DEMO_SUPERVISOR_TOTP_SECRET, clientId: null },
      { id: "d0000000-0000-4000-8000-000000000003", email: "supervisor2@example.com", name: "Mona Adel (Supervisor 2)", nameAr: "منى عادل (مشرف 2)", role: RoleType.SUPERVISOR, totp: DEMO_SUPERVISOR_TOTP_SECRET, clientId: null },
      { id: "d0000000-0000-4000-8000-000000000004", email: "client1@example.com", name: "Tarek Fahmy (Client)", nameAr: "طارق فهمي (عميل)", role: RoleType.CLIENT, totp: null, clientId: clientsData[0]!.id },
    ];

    for (const u of coreUsers) {
      await tx.user.create({
        data: {
          id: u.id,
          email: u.email,
          name: u.name,
          nameAr: u.nameAr,
          emailVerified: true,
          status: UserStatus.ACTIVE,
          locale: Locale.ar,
          twoFactorEnabled: Boolean(u.totp),
          clientId: u.clientId,
        },
      });
      await tx.userRole.create({ data: { userId: u.id, role: u.role } });
      await tx.account.create({
        data: { userId: u.id, providerId: "credential", accountId: u.id, password: passwordHash },
      });
      if (u.totp) {
        await tx.twoFactor.create({
          data: {
            userId: u.id,
            secret: encryptField(u.totp),
            backupCodes: JSON.stringify([]),
          },
        });
      }
    }

    // 3. 7 Contracts (active, expiring, expired, draft)
    const contractsSpec = [
      { id: "a0000000-0000-4000-8000-000000000001", clientId: clientsData[0]!.id, num: "CTR-2026-001", titleEn: "North Compound Operations", titleAr: "تشغيل المجمع الشمالي", status: ContractStatus.ACTIVE, start: -180, end: 185, val: "1200000.00" },
      { id: "a0000000-0000-4000-8000-000000000002", clientId: clientsData[0]!.id, num: "CTR-2026-002", titleEn: "Executive Housing Services", titleAr: "خدمات الإسكان التنفيذي", status: ContractStatus.ACTIVE, start: -340, end: 15, val: "850000.00" },
      { id: "a0000000-0000-4000-8000-000000000003", clientId: clientsData[1]!.id, num: "CTR-2026-003", titleEn: "Delta Staff Accommodation", titleAr: "إسكان موظفي دلتا", status: ContractStatus.ACTIVE, start: -300, end: 45, val: "950000.00" },
      { id: "a0000000-0000-4000-8000-000000000004", clientId: clientsData[2]!.id, num: "CTR-2026-004", titleEn: "Port Facility Maintenance", titleAr: "صيانة مرافق الميناء", status: ContractStatus.ACTIVE, start: -90, end: 275, val: "1500000.00" },
      { id: "a0000000-0000-4000-8000-000000000005", clientId: clientsData[3]!.id, num: "CTR-2026-005", titleEn: "Medical Residences Phase 1", titleAr: "السكن الطبي - المرحلة 1", status: ContractStatus.ACTIVE, start: -60, end: 300, val: "720000.00" },
      { id: "a0000000-0000-4000-8000-000000000006", clientId: clientsData[1]!.id, num: "CTR-2025-099", titleEn: "Legacy Maintenance Contract", titleAr: "عقد الصيانة السابق", status: ContractStatus.EXPIRED, start: -450, end: -85, val: "400000.00" },
      { id: "a0000000-0000-4000-8000-000000000007", clientId: clientsData[2]!.id, num: "CTR-2027-001", titleEn: "Port Expansion Draft", titleAr: "مسودة توسعة الميناء", status: ContractStatus.DRAFT, start: 30, end: 395, val: "1800000.00" },
    ];

    const clauseIds: string[] = [];
    for (const c of contractsSpec) {
      await tx.contract.create({
        data: {
          id: c.id,
          clientId: c.clientId,
          number: c.num,
          titleEn: c.titleEn,
          titleAr: c.titleAr,
          status: c.status,
          startDate: addDays(now, c.start),
          endDate: addDays(now, c.end),
          value: c.val,
          billingCycle: BillingCycle.MONTHLY,
          vatRate: "0.14",
        },
      });
      const cid = crypto.randomUUID();
      clauseIds.push(cid);
      await tx.contractClause.create({
        data: {
          id: cid,
          contractId: c.id,
          clauseGroupId: crypto.randomUUID(),
          versionNumber: 1,
          code: "SLA-01",
          titleEn: "Staffing & Facility Readiness",
          titleAr: "توفير الكوادر وجاهزية المرافق",
          descriptionEn: "Maintain 98% staffing and unit readiness.",
          descriptionAr: "الحفاظ على نسبة إشغال وجاهزية 98%.",
          effectiveFrom: addDays(now, c.start),
          targetMetric: "Readiness",
          targetValue: "98.00",
          unitOfMeasure: "%",
          deductionRuleType: DeductionRuleType.FIXED,
          deductionAmount: "2500.00",
        },
      });
    }

    // Assign Supervisor 1 to contracts 1..3, Supervisor 2 to contracts 4..5
    for (let i = 0; i < 3; i++) {
      await tx.contractMembership.create({
        data: { userId: coreUsers[1]!.id, contractId: contractsSpec[i]!.id, role: RoleType.SUPERVISOR },
      });
    }
    for (let i = 3; i < 5; i++) {
      await tx.contractMembership.create({
        data: { userId: coreUsers[2]!.id, contractId: contractsSpec[i]!.id, role: RoleType.SUPERVISOR },
      });
    }

    // 4. Job Titles, Leave Types, 60 Employees & Positions
    const jt1 = await tx.jobTitle.create({
      data: { code: "JT-ENG", titleEn: "Facility Engineer", titleAr: "مهندس مرافق", grade: 4 },
    });
    const jt2 = await tx.jobTitle.create({
      data: { code: "JT-TECH", titleEn: "Maintenance Technician", titleAr: "فني صيانة", grade: 2 },
    });
    const leaveAnnual = await tx.leaveType.create({
      data: { code: "ANNUAL", nameEn: "Annual Leave", nameAr: "إجازة سنوية", annualAllowance: 21 },
    });

    const employeeUserIds: string[] = [];
    for (let i = 1; i <= 60; i++) {
      const contractId = contractsSpec[(i - 1) % 5]!.id;
      const uid = crypto.randomUUID();
      employeeUserIds.push(uid);
      const email = `employee${i}@example.com`;

      await tx.user.create({
        data: {
          id: uid,
          email,
          name: `Employee ${i}`,
          nameAr: `موظف رقم ${i}`,
          emailVerified: true,
          status: UserStatus.ACTIVE,
          locale: Locale.ar,
        },
      });
      await tx.userRole.create({ data: { userId: uid, role: RoleType.EMPLOYEE } });
      await tx.account.create({
        data: { userId: uid, providerId: "credential", accountId: uid, password: passwordHash },
      });
      await tx.contractMembership.create({
        data: { userId: uid, contractId, role: RoleType.EMPLOYEE },
      });

      const pos = await tx.position.create({
        data: {
          contractId,
          jobTitleId: i % 3 === 0 ? jt1.id : jt2.id,
          code: `POS-${String(i).padStart(3, "0")}`,
          titleEn: i % 3 === 0 ? `Engineer ${i}` : `Technician ${i}`,
          titleAr: i % 3 === 0 ? `مهندس ${i}` : `فني ${i}`,
        },
      });

      const emp = await tx.employee.create({
        data: {
          userId: uid,
          contractId,
          employeeNumber: `EMP-${String(i).padStart(4, "0")}`,
          fullNameEn: `Fictional Employee ${i}`,
          fullNameAr: `موظف افتراضي ${i}`,
          nationalIdEncrypted: encryptField(`2900101000${String(i).padStart(4, "0")}`),
          nationalIdHmac: computeBlindIndex(`2900101000${String(i).padStart(4, "0")}`),
          birthDate: new Date("1990-01-01"),
          hireDate: new Date("2022-01-01"),
          expectedRetirementDate: new Date("2050-01-01"),
          familySize: (i % 4) + 1,
        },
      });

      await tx.leaveBalance.create({
        data: {
          contractId,
          employeeId: emp.id,
          leaveTypeId: leaveAnnual.id,
          year: now.getUTCFullYear(),
          entitledDays: 21,
          usedDays: i % 5,
        },
      });

      // Leave 5 positions vacant
      if (i <= 55) {
        await tx.positionAssignment.create({
          data: {
            contractId,
            positionId: pos.id,
            employeeId: emp.id,
            isPrimary: true,
            status: AssignmentStatus.ACTIVE,
            startDate: new Date("2025-01-01"),
          },
        });
      }
    }

    // 5. 3 Unit Groups & 40 Units
    const groupIds: string[] = [];
    for (let g = 1; g <= 3; g++) {
      const grp = await tx.unitGroup.create({
        data: {
          contractId: contractsSpec[g - 1]!.id,
          code: `UG-0${g}`,
          nameEn: `Compound ${g}`,
          nameAr: `المجمع السكني ${g}`,
        },
      });
      groupIds.push(grp.id);
    }

    const unitIds: string[] = [];
    for (let u = 1; u <= 40; u++) {
      const grpIdx = (u - 1) % 3;
      const status =
        u <= 15
          ? UnitStatus.OCCUPIED
          : u <= 18
            ? UnitStatus.UNDER_MAINTENANCE
            : UnitStatus.AVAILABLE;
      const unit = await tx.unit.create({
        data: {
          contractId: contractsSpec[grpIdx]!.id,
          unitGroupId: groupIds[grpIdx]!,
          code: `U-${100 + u}`,
          unitType: u % 2 === 0 ? "2BR" : "1BR",
          maxFamilySize: u % 2 === 0 ? 4 : 2,
          status,
          readiness: status === UnitStatus.UNDER_MAINTENANCE ? UnitReadiness.NOT_READY : UnitReadiness.READY,
          readinessReason: status === UnitStatus.UNDER_MAINTENANCE ? "Scheduled HVAC overhaul" : null,
        },
      });
      unitIds.push(unit.id);
    }

    // 6. 15 Residents + Allocations + Waiting List + Requests
    for (let r = 1; r <= 15; r++) {
      const rid = crypto.randomUUID();
      const contractId = contractsSpec[(r - 1) % 3]!.id;
      await tx.user.create({
        data: {
          id: rid,
          email: `resident${r}@example.com`,
          name: `Resident ${r}`,
          nameAr: `ساكن ${r}`,
          emailVerified: true,
          status: UserStatus.ACTIVE,
          locale: Locale.ar,
        },
      });
      await tx.userRole.create({ data: { userId: rid, role: RoleType.RESIDENT } });
      await tx.account.create({
        data: { userId: rid, providerId: "credential", accountId: rid, password: passwordHash },
      });
      await tx.contractMembership.create({
        data: { userId: rid, contractId, role: RoleType.RESIDENT },
      });

      await tx.allocation.create({
        data: {
          contractId,
          unitId: unitIds[r - 1]!,
          residentUserId: rid,
          status: AllocationStatus.ACTIVE,
          startDate: addDays(now, -60),
        },
      });
    }

    // Waitlisted requests for employees 1..5
    for (let w = 0; w < 5; w++) {
      const req = await tx.request.create({
        data: {
          contractId: contractsSpec[0]!.id,
          requesterId: employeeUserIds[w]!,
          unitGroupId: groupIds[0]!,
          type: RequestType.UNIT_APPLICATION,
          status: RequestStatus.WAITLISTED,
          submittedAt: addDays(now, -(20 - w)),
          preferredUnitType: "2BR",
          payload: { notes: "Housing application" },
        },
      });
      await tx.waitingListEntry.create({
        data: {
          contractId: contractsSpec[0]!.id,
          unitGroupId: groupIds[0]!,
          unitType: "2BR",
          requestId: req.id,
          applicantId: employeeUserIds[w]!,
          submittedAt: req.submittedAt!,
          sequence: req.sequence,
          isActive: true,
        },
      });
    }

    // 7. Tasks (including overdue)
    await tx.task.createMany({
      data: [
        {
          contractId: contractsSpec[0]!.id,
          unitId: unitIds[15]!,
          type: TaskType.MAINTENANCE,
          priority: TaskPriority.HIGH,
          status: TaskStatus.IN_PROGRESS,
          titleEn: "Chiller Pump Replacement",
          titleAr: "استبدال مضخة التبريد",
          description: "Replace main chilled water pump",
          assigneeId: employeeUserIds[0]!,
          reportedById: coreUsers[1]!.id,
          dueAt: addDays(now, -3), // overdue!
        },
        {
          contractId: contractsSpec[0]!.id,
          unitId: unitIds[0]!,
          type: TaskType.INSPECTION,
          priority: TaskPriority.MEDIUM,
          status: TaskStatus.VERIFIED,
          titleEn: "Quarterly Fire Inspection",
          titleAr: "فحص السلامة الربع سنوي",
          description: "Annual safety check",
          assigneeId: employeeUserIds[1]!,
          reportedById: coreUsers[1]!.id,
          dueAt: addDays(now, 5),
          completedAt: addDays(now, -1),
          verifiedAt: now,
          verifiedById: coreUsers[1]!.id,
        },
      ],
    });

    // 8. Violations & Invoices (Paid, Partial, Overdue)
    await tx.violation.create({
      data: {
        contractId: contractsSpec[0]!.id,
        clauseId: clauseIds[0]!,
        status: ViolationStatus.APPROVED,
        occurredOn: addDays(now, -15),
        descriptionEn: "Delayed generator inspection",
        descriptionAr: "تأخر فحص المولد الاحتياطي",
        calculatedAmount: "2500.00",
        calculationBreakdown: { ruleType: "FIXED", finalAmount: "2500.00" },
        createdById: coreUsers[1]!.id,
        approvedById: coreUsers[0]!.id,
        approvedAt: addDays(now, -10),
      },
    });

    await tx.invoice.create({
      data: {
        contractId: contractsSpec[0]!.id,
        number: "INV-2026-00001",
        status: InvoiceStatus.PAID,
        periodStart: addDays(now, -90),
        periodEnd: addDays(now, -61),
        issueDate: addDays(now, -60),
        dueDate: addDays(now, -30),
        subtotal: "100000.00",
        taxableAmount: "100000.00",
        vatAmount: "14000.00",
        totalAmount: "114000.00",
        paidAmount: "114000.00",
      },
    });

    const overdueInv = await tx.invoice.create({
      data: {
        contractId: contractsSpec[0]!.id,
        number: "INV-2026-00002",
        status: InvoiceStatus.PARTIALLY_PAID,
        periodStart: addDays(now, -60),
        periodEnd: addDays(now, -31),
        issueDate: addDays(now, -45),
        dueDate: addDays(now, -15), // overdue!
        subtotal: "100000.00",
        deductionsTotal: "2500.00",
        taxableAmount: "97500.00",
        vatAmount: "13650.00",
        totalAmount: "111150.00",
        paidAmount: "50000.00",
      },
    });

    await tx.payment.create({
      data: {
        contractId: contractsSpec[0]!.id,
        invoiceId: overdueInv.id,
        amount: "50000.00",
        paidDate: addDays(now, -20),
        method: PaymentMethod.BANK_TRANSFER,
        reference: "DEMO-TX-001",
        recordedById: coreUsers[0]!.id,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: coreUsers[0]!.id,
        action: "DEMO_SEED_COMPLETED",
        entityType: "System",
        after: { clients: 4, contracts: 7, employees: 60, units: 40, residents: 15 },
      },
    });

    console.log("Demo seed completed successfully.");
  });
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

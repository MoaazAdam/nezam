import {
  ContractStatus,
  InvoiceStatus,
  Locale,
  OfferExpiryPolicy,
  OfferStatus,
  RequestStatus,
  RoleType,
  TaskStatus,
  UnitStatus,
} from "@/generated/prisma/client";
import { withDbContext } from "@/lib/db/context";

/**
 * BR-24: Idempotent alert dispatch using unique (eventType, entityId, threshold).
 */
async function dispatchAlertOnce(params: {
  eventType: string;
  entityId: string;
  threshold: string;
  userId: string;
  contractId: string | null;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  linkUrl?: string;
}): Promise<boolean> {
  return withDbContext({ role: "worker", systemJob: true }, async (tx) => {
    const exists = await tx.alertDispatch.findUnique({
      where: {
        eventType_entityId_threshold: {
          eventType: params.eventType,
          entityId: params.entityId,
          threshold: params.threshold,
        },
      },
    });
    if (exists) return false;

    await tx.alertDispatch.create({
      data: {
        eventType: params.eventType,
        entityId: params.entityId,
        threshold: params.threshold,
      },
    });

    await tx.notification.create({
      data: {
        userId: params.userId,
        contractId: params.contractId,
        type: params.eventType,
        titleEn: params.titleEn,
        titleAr: params.titleAr,
        bodyEn: params.bodyEn,
        bodyAr: params.bodyAr,
        linkUrl: params.linkUrl ?? null,
      },
    });

    const user = await tx.user.findUnique({
      where: { id: params.userId },
      select: { email: true, locale: true },
    });

    if (user) {
      const isAr = user.locale === Locale.ar;
      const subject = isAr ? params.titleAr : params.titleEn;
      const body = isAr ? params.bodyAr : params.bodyEn;
      await tx.emailOutbox.create({
        data: {
          toEmail: user.email,
          locale: user.locale,
          subject,
          htmlBody: `<p>${body}</p>`,
          textBody: body,
        },
      });
    }

    return true;
  });
}

export async function runAlertSweep(now = new Date()): Promise<{
  alertsCreated: number;
  offersExpired: number;
}> {
  let alertsCreated = 0;
  let offersExpired = 0;

  const data = await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
    const admins = await tx.userRole.findMany({
      where: { role: RoleType.ADMIN },
      select: { userId: true },
    });
    const adminIds = admins.map((a) => a.userId);

    const activeContracts = await tx.contract.findMany({
      where: { status: ContractStatus.ACTIVE, archivedAt: null },
      include: { memberships: true },
    });

    const overdueTasks = await tx.task.findMany({
      where: {
        dueAt: { lt: now },
        status: { notIn: [TaskStatus.COMPLETED, TaskStatus.VERIFIED, TaskStatus.CANCELLED] },
        archivedAt: null,
      },
    });

    const overdueInvoices = await tx.invoice.findMany({
      where: {
        dueDate: { lt: now },
        status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
        archivedAt: null,
      },
    });

    const expiredOffers = await tx.unitOffer.findMany({
      where: { status: OfferStatus.PENDING, expiresAt: { lt: now } },
      include: { unit: { include: { unitGroup: true } } },
    });

    return { adminIds, activeContracts, overdueTasks, overdueInvoices, expiredOffers };
  });

  // 1. Contract expiry alerts (90, 60, 30, 7 days)
  const thresholds = [90, 60, 30, 7];
  for (const c of data.activeContracts) {
    const daysLeft = Math.ceil((c.endDate.getTime() - now.getTime()) / 86_400_000);
    for (const t of thresholds) {
      if (daysLeft <= t && daysLeft >= 0) {
        const recipients = Array.from(
          new Set([...data.adminIds, ...c.memberships.map((m) => m.userId)])
        );
        for (const uid of recipients) {
          const sent = await dispatchAlertOnce({
            eventType: "CONTRACT_EXPIRY",
            entityId: c.id,
            threshold: `${t}d:${uid}`,
            userId: uid,
            contractId: c.id,
            titleEn: `Contract ${c.number} expires in ${daysLeft} days`,
            titleAr: `العقد ${c.number} ينتهي خلال ${daysLeft} يوماً`,
            bodyEn: `Contract "${c.titleEn}" (${c.number}) is expiring soon.`,
            bodyAr: `العقد "${c.titleAr}" (${c.number}) أوشك على الانتهاء.`,
            linkUrl: `/contracts/${c.id}`,
          });
          if (sent) alertsCreated += 1;
        }
      }
    }
  }

  // 2. Overdue tasks
  for (const task of data.overdueTasks) {
    const targetUser = data.adminIds[0];
    if (targetUser) {
      const sent = await dispatchAlertOnce({
        eventType: "TASK_OVERDUE",
        entityId: task.id,
        threshold: "overdue",
        userId: targetUser,
        contractId: task.contractId,
        titleEn: `Overdue task: ${task.titleEn}`,
        titleAr: `مهمة متأخرة: ${task.titleAr}`,
        bodyEn: `Task "${task.titleEn}" passed its SLA due date.`,
        bodyAr: `تجاوزت المهمة "${task.titleAr}" موعد الاستحقاق المحدد.`,
        linkUrl: "/tasks",
      });
      if (sent) alertsCreated += 1;
    }
  }

  // 3. Overdue invoices
  for (const inv of data.overdueInvoices) {
    const targetUser = data.adminIds[0];
    if (targetUser) {
      const sent = await dispatchAlertOnce({
        eventType: "INVOICE_OVERDUE",
        entityId: inv.id,
        threshold: "overdue",
        userId: targetUser,
        contractId: inv.contractId,
        titleEn: `Overdue invoice: ${inv.number ?? inv.id}`,
        titleAr: `فاتورة متأخرة: ${inv.number ?? inv.id}`,
        bodyEn: `Invoice ${inv.number} is past due.`,
        bodyAr: `الفاتورة ${inv.number} تجاوزت تاريخ الاستحقاق.`,
        linkUrl: "/invoices",
      });
      if (sent) alertsCreated += 1;
    }
  }

  // 4. Expire lapsed UnitOffers & release RESERVED units
  for (const offer of data.expiredOffers) {
    await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
      await tx.unitOffer.update({
        where: { id: offer.id },
        data: { status: OfferStatus.EXPIRED, version: { increment: 1 } },
      });
      await tx.unit.update({
        where: { id: offer.unitId },
        data: { status: UnitStatus.AVAILABLE, version: { increment: 1 } },
      });
      const keep = offer.unit.unitGroup.offerExpiryPolicy === OfferExpiryPolicy.KEEP_POSITION;
      await tx.waitingListEntry.updateMany({
        where: { requestId: offer.requestId },
        data: { isActive: keep, removedReason: keep ? null : "Offer expired" },
      });
      await tx.request.update({
        where: { id: offer.requestId },
        data: {
          status: keep ? RequestStatus.WAITLISTED : RequestStatus.CANCELLED,
          version: { increment: 1 },
        },
      });
    });
    offersExpired += 1;
  }

  return { alertsCreated, offersExpired };
}

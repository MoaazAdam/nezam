import { InvoiceStatus, PaymentMethod, ViolationStatus } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import {
  addMoney,
  compareMoney,
  minMoney,
  multiplyMoney,
  roundMoney,
  subtractMoney,
} from "@/lib/db/money";
import { AppError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit/audit.service";

export async function createDraftInvoice(
  actor: AuthenticatedContext,
  input: {
    contractId: string;
    periodStart: string;
    periodEnd: string;
    lines: Array<{
      descriptionEn: string;
      descriptionAr: string;
      quantity: string;
      unitPrice: string;
    }>;
    violationIds?: string[];
    idempotencyKey?: string;
  }
) {
  assertAreaAccess(actor, "invoices", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    if (input.idempotencyKey) {
      const existingIdem = await tx.idempotencyRecord.findUnique({
        where: {
          userId_endpoint_key: {
            userId: actor.userId,
            endpoint: "POST:/api/v1/invoices",
            key: input.idempotencyKey,
          },
        },
      });
      if (existingIdem) {
        return existingIdem.responseBody as unknown as Awaited<ReturnType<typeof tx.invoice.create>>;
      }
    }

    const contract = await tx.contract.findFirst({
      where: { id: input.contractId, archivedAt: null },
    });
    if (!contract) throw new AppError("NOT_FOUND", "Contract not found.");

    // BR-23: Round each line half-up; subtotal is sum of rounded lines
    const computedLines = input.lines.map((l) => {
      const lineTotal = multiplyMoney(l.unitPrice, l.quantity);
      return { ...l, unitPrice: roundMoney(l.unitPrice), lineTotal };
    });

    const subtotal = computedLines.reduce(
      (acc, l) => addMoney(acc, l.lineTotal),
      "0.00"
    );

    let invoice;
    try {
      invoice = await tx.invoice.create({
        data: {
          contractId: contract.id,
          status: InvoiceStatus.DRAFT,
          periodStart: new Date(input.periodStart),
          periodEnd: new Date(input.periodEnd),
          vatRate: contract.vatRate,
          subtotal,
          taxableAmount: subtotal,
          vatAmount: multiplyMoney(subtotal, contract.vatRate.toString()),
          totalAmount: addMoney(subtotal, multiplyMoney(subtotal, contract.vatRate.toString())),
        },
      });
    } catch {
      throw new AppError(
        "DUPLICATE_RECORD",
        "A non-cancelled invoice already exists for this contract billing period."
      );
    }

    await tx.invoiceLine.createMany({
      data: computedLines.map((l) => ({
        contractId: contract.id,
        invoiceId: invoice.id,
        descriptionEn: l.descriptionEn,
        descriptionAr: l.descriptionAr,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        lineTotal: l.lineTotal,
      })),
    });

    // BR-21 & BR-22: Apply approved violations only, capped at violation remaining & invoice subtotal
    let deductionsTotal = "0.00";
    let remainingTaxableCapacity = subtotal;

    if (input.violationIds && input.violationIds.length > 0) {
      for (const vid of input.violationIds) {
        if (compareMoney(remainingTaxableCapacity, "0.00") <= 0) break;

        const v = await tx.violation.findFirst({
          where: { id: vid, contractId: contract.id, archivedAt: null },
        });
        if (!v) throw new AppError("NOT_FOUND", "Violation not found.");
        if (v.status !== ViolationStatus.APPROVED) {
          throw new AppError(
            "BUSINESS_RULE_VIOLATION",
            "BR-22: Only approved violations can be deducted from invoices."
          );
        }

        const violationRemaining = subtractMoney(
          v.calculatedAmount.toString(),
          v.appliedAmount.toString()
        );
        if (compareMoney(violationRemaining, "0.00") <= 0) continue;

        const toApply = minMoney(violationRemaining, remainingTaxableCapacity);
        if (compareMoney(toApply, "0.00") <= 0) continue;

        await tx.deductionApplication.create({
          data: {
            contractId: contract.id,
            violationId: v.id,
            invoiceId: invoice.id,
            amount: toApply,
          },
        });

        await tx.violation.update({
          where: { id: v.id },
          data: {
            appliedAmount: addMoney(v.appliedAmount.toString(), toApply),
            version: { increment: 1 },
          },
        });

        deductionsTotal = addMoney(deductionsTotal, toApply);
        remainingTaxableCapacity = subtractMoney(remainingTaxableCapacity, toApply);
      }
    }

    const taxableAmount = subtractMoney(subtotal, deductionsTotal);
    const vatAmount = multiplyMoney(taxableAmount, contract.vatRate.toString());
    const totalAmount = addMoney(taxableAmount, vatAmount);

    const finalizedDraft = await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        deductionsTotal,
        taxableAmount,
        vatAmount,
        totalAmount,
      },
      include: { lines: true, deductions: true },
    });

    if (input.idempotencyKey) {
      await tx.idempotencyRecord.create({
        data: {
          userId: actor.userId,
          endpoint: "POST:/api/v1/invoices",
          key: input.idempotencyKey,
          responseCode: 201,
          responseBody: JSON.parse(JSON.stringify(finalizedDraft)),
        },
      });
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId: contract.id,
      action: "INVOICE_DRAFT_CREATED",
      entityType: "Invoice",
      entityId: finalizedDraft.id,
      ipAddress: actor.ipAddress,
      after: { subtotal, deductionsTotal, taxableAmount, vatAmount, totalAmount },
    });

    return finalizedDraft;
  });
}

/**
 * BR-18: Assign gapless sequential invoice number at issue time using a locked counter.
 */
export async function issueInvoice(
  actor: AuthenticatedContext,
  invoiceId: string,
  dueDays = 30
) {
  assertAreaAccess(actor, "invoices", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const inv = await tx.invoice.findFirst({
      where: { id: invoiceId, archivedAt: null },
    });
    if (!inv) throw new AppError("NOT_FOUND", "Invoice not found.");
    if (inv.status !== InvoiceStatus.DRAFT) {
      throw new AppError("BUSINESS_RULE_VIOLATION", "Only draft invoices can be issued.");
    }

    const year = new Date().getUTCFullYear();
    const seqKey = `INVOICE_${year}`;

    await tx.numberSequence.upsert({
      where: { key: seqKey },
      create: { key: seqKey, prefix: `INV-${year}-`, lastNumber: 0 },
      update: {},
    });

    const lockedSeq = await tx.$queryRaw<
      Array<{ id: string; prefix: string; lastNumber: number }>
    >`SELECT "id", "prefix", "lastNumber" FROM "number_sequences" WHERE "key" = ${seqKey} FOR UPDATE`;

    const seq = lockedSeq[0]!;
    const nextNum = seq.lastNumber + 1;
    await tx.numberSequence.update({
      where: { id: seq.id },
      data: { lastNumber: nextNum },
    });

    const invoiceNumber = `${seq.prefix}${String(nextNum).padStart(5, "0")}`;
    const issueDate = new Date();
    const dueDate = new Date(issueDate.getTime() + dueDays * 86_400_000);

    const issued = await tx.invoice.update({
      where: { id: inv.id },
      data: {
        number: invoiceNumber,
        status: InvoiceStatus.ISSUED,
        issueDate,
        dueDate,
        version: { increment: 1 },
      },
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId: inv.contractId,
      action: "INVOICE_ISSUED",
      entityType: "Invoice",
      entityId: inv.id,
      ipAddress: actor.ipAddress,
      after: { number: invoiceNumber, totalAmount: inv.totalAmount.toString() },
    });

    return issued;
  });
}

/**
 * BR-19 & BR-21: Issued invoices are immutable; correct with CreditNote.
 * Full credit note releases applied violation deductions back for future invoices.
 */
export async function issueCreditNote(
  actor: AuthenticatedContext,
  invoiceId: string,
  input: { amount: string; reason: string; isFullCredit?: boolean }
) {
  assertAreaAccess(actor, "invoices", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const inv = await tx.invoice.findFirst({
      where: { id: invoiceId, archivedAt: null },
      include: { deductions: true },
    });
    if (!inv) throw new AppError("NOT_FOUND", "Invoice not found.");
    if (inv.status === InvoiceStatus.DRAFT || inv.status === InvoiceStatus.CANCELLED) {
      throw new AppError("BUSINESS_RULE_VIOLATION", "BR-19: Only issued invoices can be credited.");
    }

    const creditAmount = input.isFullCredit
      ? subtractMoney(inv.totalAmount.toString(), inv.creditedAmount.toString())
      : roundMoney(input.amount);

    const maxCredible = subtractMoney(inv.totalAmount.toString(), inv.creditedAmount.toString());
    if (compareMoney(creditAmount, "0.00") <= 0 || compareMoney(creditAmount, maxCredible) > 0) {
      throw new AppError("VALIDATION_ERROR", "Invalid credit note amount.");
    }

    const cnNumber = `CN-${inv.number}-${Date.now().toString().slice(-4)}`;
    const cn = await tx.creditNote.create({
      data: {
        contractId: inv.contractId,
        invoiceId: inv.id,
        number: cnNumber,
        amount: creditAmount,
        isFullCredit: Boolean(input.isFullCredit),
        reason: input.reason,
        issuedById: actor.userId,
      },
    });

    const newCredited = addMoney(inv.creditedAmount.toString(), creditAmount);
    const nextStatus =
      compareMoney(newCredited, inv.totalAmount.toString()) >= 0
        ? InvoiceStatus.CANCELLED
        : inv.status;

    await tx.invoice.update({
      where: { id: inv.id },
      data: {
        creditedAmount: newCredited,
        status: nextStatus,
        version: { increment: 1 },
      },
    });

    // BR-21: Full credit note releases deductions back to violation
    if (input.isFullCredit) {
      for (const d of inv.deductions) {
        if (d.releasedAt) continue;
        await tx.deductionApplication.update({
          where: { id: d.id },
          data: { releasedAt: new Date() },
        });
        const v = await tx.violation.findUniqueOrThrow({ where: { id: d.violationId } });
        await tx.violation.update({
          where: { id: v.id },
          data: {
            appliedAmount: subtractMoney(v.appliedAmount.toString(), d.amount.toString()),
            version: { increment: 1 },
          },
        });
      }
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId: inv.contractId,
      action: "CREDIT_NOTE_ISSUED",
      entityType: "CreditNote",
      entityId: cn.id,
      ipAddress: actor.ipAddress,
      after: { amount: creditAmount, isFullCredit: Boolean(input.isFullCredit) },
    });

    return cn;
  });
}

/**
 * BR-20: Payments cannot exceed outstanding balance; reversals are recorded, not deleted.
 */
export async function recordPayment(
  actor: AuthenticatedContext,
  invoiceId: string,
  input: {
    amount: string;
    paidDate: string;
    method: PaymentMethod;
    reference?: string;
    idempotencyKey?: string;
  }
) {
  assertAreaAccess(actor, "invoices", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    if (input.idempotencyKey) {
      const existingIdem = await tx.idempotencyRecord.findUnique({
        where: {
          userId_endpoint_key: {
            userId: actor.userId,
            endpoint: `POST:/api/v1/invoices/${invoiceId}/payments`,
            key: input.idempotencyKey,
          },
        },
      });
      if (existingIdem) {
        return existingIdem.responseBody as unknown as Awaited<ReturnType<typeof tx.payment.create>>;
      }
    }

    const inv = await tx.invoice.findFirst({ where: { id: invoiceId, archivedAt: null } });
    if (!inv) throw new AppError("NOT_FOUND", "Invoice not found.");
    if (inv.status === InvoiceStatus.DRAFT || inv.status === InvoiceStatus.CANCELLED) {
      throw new AppError("BUSINESS_RULE_VIOLATION", "Cannot pay a draft or cancelled invoice.");
    }

    const payAmount = roundMoney(input.amount);
    const outstanding = subtractMoney(
      subtractMoney(inv.totalAmount.toString(), inv.creditedAmount.toString()),
      inv.paidAmount.toString()
    );

    if (compareMoney(payAmount, "0.00") <= 0 || compareMoney(payAmount, outstanding) > 0) {
      throw new AppError(
        "BUSINESS_RULE_VIOLATION",
        "BR-20: Payment amount must be positive and cannot exceed outstanding balance."
      );
    }

    const payment = await tx.payment.create({
      data: {
        contractId: inv.contractId,
        invoiceId: inv.id,
        amount: payAmount,
        paidDate: new Date(input.paidDate),
        method: input.method,
        reference: input.reference ?? null,
        recordedById: actor.userId,
      },
    });

    const newPaid = addMoney(inv.paidAmount.toString(), payAmount);
    const netDue = subtractMoney(inv.totalAmount.toString(), inv.creditedAmount.toString());
    const nextStatus =
      compareMoney(newPaid, netDue) >= 0 ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID;

    await tx.invoice.update({
      where: { id: inv.id },
      data: { paidAmount: newPaid, status: nextStatus, version: { increment: 1 } },
    });

    if (input.idempotencyKey) {
      await tx.idempotencyRecord.create({
        data: {
          userId: actor.userId,
          endpoint: `POST:/api/v1/invoices/${invoiceId}/payments`,
          key: input.idempotencyKey,
          responseCode: 201,
          responseBody: JSON.parse(JSON.stringify(payment)),
        },
      });
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      contractId: inv.contractId,
      action: "PAYMENT_RECORDED",
      entityType: "Payment",
      entityId: payment.id,
      ipAddress: actor.ipAddress,
      after: { amount: payAmount, invoiceStatus: nextStatus },
    });

    return payment;
  });
}

export async function reversePayment(
  actor: AuthenticatedContext,
  paymentId: string,
  reason: string
) {
  assertAreaAccess(actor, "invoices", "write");

  return withDbContext({ userId: actor.userId, isAdmin: true }, async (tx) => {
    const orig = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!orig || orig.isReversal) throw new AppError("NOT_FOUND", "Payment not found.");

    const existingReversal = await tx.payment.findFirst({ where: { reversesId: orig.id } });
    if (existingReversal) {
      throw new AppError("CONFLICT", "Payment has already been reversed.");
    }

    const reversal = await tx.payment.create({
      data: {
        contractId: orig.contractId,
        invoiceId: orig.invoiceId,
        amount: multiplyMoney(orig.amount.toString(), "-1"),
        paidDate: new Date(),
        method: orig.method,
        reference: `REVERSAL: ${reason}`,
        isReversal: true,
        reversesId: orig.id,
        recordedById: actor.userId,
      },
    });

    const inv = await tx.invoice.findUniqueOrThrow({ where: { id: orig.invoiceId } });
    const newPaid = subtractMoney(inv.paidAmount.toString(), orig.amount.toString());
    const nextStatus =
      compareMoney(newPaid, "0.00") <= 0 ? InvoiceStatus.ISSUED : InvoiceStatus.PARTIALLY_PAID;

    await tx.invoice.update({
      where: { id: inv.id },
      data: { paidAmount: newPaid, status: nextStatus, version: { increment: 1 } },
    });

    return reversal;
  });
}

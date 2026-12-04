import { getTranslations } from "next-intl/server";
import { Receipt, CheckCircle2, Clock } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { withDbContext } from "@/lib/db/context";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText, MoneyValue } from "@/components/ui/bidi";
import { ExportActions } from "./export-actions";

export default async function InvoicesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await requireAuthContext();
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.invoices");
  const tStatuses = await getTranslations("statuses");

  const items = await withDbContext(
    { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
    async (tx) =>
      tx.invoice.findMany({
        where: { archivedAt: null },
        include: { contract: { select: { number: true } } },
        orderBy: { createdAt: "desc" },
        take: 30,
      })
  );

  const totals = items.reduce(
    (acc, inv) => {
      acc.total += Number(inv.totalAmount);
      acc.paid += Number(inv.paidAmount);
      return acc;
    },
    { total: 0, paid: 0 }
  );
  const outstanding = Math.max(0, totals.total - totals.paid);
  const currency = tApp("currency");

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("invoices")}
        subtitle={tPages("subtitle")}
        count={items.length}
        countLabel={tApp("records")}
        actions={<ExportActions locale={locale} />}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="nezam-card flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {tPages("totalInvoiced")}
            </p>
            <p className="mt-1.5 text-lg font-bold text-[var(--text-primary)]">
              <MoneyValue value={totals.total} currency={currency} />
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--bg-muted)] text-[var(--accent-teal)]">
            <Receipt className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="nezam-card flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {tPages("totalPaid")}
            </p>
            <p className="mt-1.5 text-lg font-bold text-emerald-600 dark:text-emerald-400">
              <MoneyValue value={totals.paid} currency={currency} />
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="nezam-card flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {tPages("totalOutstanding")}
            </p>
            <p className="mt-1.5 text-lg font-bold text-amber-600 dark:text-amber-400">
              <MoneyValue value={outstanding} currency={currency} />
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
            <Clock className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>
      </div>

      <div className="nezam-table-wrap">
        <table className="nezam-table">
          <thead>
            <tr>
              <th>{tPages("number")}</th>
              <th>{tPages("contract")}</th>
              <th>{tApp("status")}</th>
              <th>{tPages("subtotal")}</th>
              <th>{tPages("deductions")}</th>
              <th>{tPages("totalAmount")}</th>
              <th>{tPages("paid")}</th>
              <th>{tPages("balance")}</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <EmptyState
                    icon={Receipt}
                    title={tApp("noData")}
                    hint={tApp("noDataHint")}
                  />
                </td>
              </tr>
            ) : (
              items.map((inv) => {
                const balance = Math.max(
                  0,
                  Number(inv.totalAmount) - Number(inv.paidAmount)
                );
                const statusLabel = tStatuses.has(inv.status)
                  ? tStatuses(inv.status)
                  : inv.status;
                return (
                  <tr key={inv.id}>
                    <td className="text-xs font-medium text-[var(--text-primary)]">
                      {inv.number ? (
                        <LtrText>{inv.number}</LtrText>
                      ) : (
                        <span className="text-[var(--text-secondary)]">
                          ({tPages("draft")})
                        </span>
                      )}
                    </td>
                    <td className="text-xs text-[var(--text-secondary)]">
                      <LtrText>{inv.contract.number}</LtrText>
                    </td>
                    <td>
                      <StatusBadge status={inv.status} label={statusLabel} />
                    </td>
                    <td className="text-xs text-[var(--text-secondary)]">
                      <MoneyValue value={inv.subtotal} currency={currency} />
                    </td>
                    <td className="text-xs text-rose-600 dark:text-rose-400">
                      <MoneyValue value={inv.deductionsTotal} currency={currency} />
                    </td>
                    <td className="text-xs font-semibold text-[var(--text-primary)]">
                      <MoneyValue value={inv.totalAmount} currency={currency} />
                    </td>
                    <td className="text-xs text-emerald-600 dark:text-emerald-400">
                      <MoneyValue value={inv.paidAmount} currency={currency} />
                    </td>
                    <td className="text-xs font-medium text-[var(--text-primary)]">
                      <MoneyValue value={balance} currency={currency} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

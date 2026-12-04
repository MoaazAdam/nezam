import { getTranslations } from "next-intl/server";
import { ShieldAlert } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { withDbContext } from "@/lib/db/context";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText, MoneyValue } from "@/components/ui/bidi";

export default async function CompliancePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await requireAuthContext();
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.compliance");
  const tStatuses = await getTranslations("statuses");
  const currency = tApp("currency");

  const items = await withDbContext(
    { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
    async (tx) =>
      tx.violation.findMany({
        where: { archivedAt: null },
        include: { clause: { select: { code: true, titleEn: true, titleAr: true } } },
        orderBy: { occurredOn: "desc" },
        take: 30,
      })
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("compliance")}
        subtitle={tPages("subtitle")}
        count={items.length}
        countLabel={tApp("records")}
      />

      <div className="nezam-table-wrap">
        <table className="nezam-table">
          <thead>
            <tr>
              <th>{tPages("clause")}</th>
              <th>{tPages("description")}</th>
              <th>{tApp("status")}</th>
              <th>{tPages("calculated")}</th>
              <th>{tPages("applied")}</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <EmptyState
                    icon={ShieldAlert}
                    title={tApp("noData")}
                    hint={tApp("noDataHint")}
                  />
                </td>
              </tr>
            ) : (
              items.map((v) => (
                <tr key={v.id}>
                  <td className="text-xs font-semibold text-[var(--text-primary)]">
                    <LtrText>{v.clause.code}</LtrText>
                  </td>
                  <td className="text-[var(--text-primary)]">
                    {locale === "ar" ? v.descriptionAr : v.descriptionEn}
                  </td>
                  <td>
                    <StatusBadge
                      status={v.status}
                      label={tStatuses.has(v.status) ? tStatuses(v.status) : v.status}
                    />
                  </td>
                  <td className="text-xs text-[var(--text-secondary)]">
                    <MoneyValue value={v.calculatedAmount} currency={currency} />
                  </td>
                  <td className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    <MoneyValue value={v.appliedAmount} currency={currency} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

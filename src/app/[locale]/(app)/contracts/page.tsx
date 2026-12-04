import { getTranslations } from "next-intl/server";
import { FileSignature } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { listContracts } from "@/modules/contracts/contracts.service";
import { Link } from "@/i18n/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText, MoneyValue } from "@/components/ui/bidi";

export default async function ContractsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await requireAuthContext();
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.contracts");
  const tStatuses = await getTranslations("statuses");
  const data = await listContracts(ctx, { page: 1, pageSize: 25 });
  const currency = tApp("currency");

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("contracts")}
        subtitle={tPages("subtitle")}
        count={data.items.length}
        countLabel={tApp("records")}
      />

      <div className="nezam-table-wrap">
        <table className="nezam-table">
          <thead>
            <tr>
              <th>{tPages("number")}</th>
              <th>{tPages("title")}</th>
              <th>{tApp("status")}</th>
              <th>{tPages("value")}</th>
              <th>{tPages("period")}</th>
            </tr>
          </thead>
          <tbody>
            {data.items.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <EmptyState
                    icon={FileSignature}
                    title={tApp("noData")}
                    hint={tApp("noDataHint")}
                  />
                </td>
              </tr>
            ) : (
              data.items.map((c) => {
                const statusLabel = tStatuses.has(c.status)
                  ? tStatuses(c.status)
                  : c.status;
                return (
                  <tr key={c.id}>
                    <td className="text-xs font-medium">
                      <Link
                        href={`/contracts/${c.id}`}
                        className="text-[var(--accent-teal)] hover:underline"
                      >
                        <LtrText>{c.number}</LtrText>
                      </Link>
                    </td>
                    <td className="font-medium text-[var(--text-primary)]">
                      <Link href={`/contracts/${c.id}`} className="hover:text-[var(--accent-teal)]">
                        {locale === "ar" ? c.titleAr : c.titleEn}
                      </Link>
                    </td>
                    <td>
                      <StatusBadge status={c.status} label={statusLabel} />
                    </td>
                    <td className="text-xs font-semibold text-[var(--text-primary)]">
                      <MoneyValue value={c.value} currency={currency} />
                    </td>
                    <td className="text-xs text-[var(--text-secondary)]">
                      <LtrText>
                        {c.startDate.toISOString().slice(0, 10)} →{" "}
                        {c.endDate.toISOString().slice(0, 10)}
                      </LtrText>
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

import { getTranslations } from "next-intl/server";
import { Users } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { listPositions } from "@/modules/hr/hr.service";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText } from "@/components/ui/bidi";

export default async function HrPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await requireAuthContext();
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.hr");
  const tStatuses = await getTranslations("statuses");
  const positions = await listPositions(ctx, { page: 1, pageSize: 25 });

  const filledCount = positions.items.filter((p) => Boolean(p.assignments[0]?.employee)).length;
  const vacantCount = positions.items.length - filledCount;

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("hr")}
        subtitle={tPages("subtitle")}
        count={positions.items.length}
        countLabel={tApp("records")}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="nezam-card p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {tPages("totalPositions")}
          </p>
          <p className="mt-1.5 text-xl font-bold text-[var(--text-primary)] tabular-nums">
            {positions.items.length}
          </p>
        </div>
        <div className="nezam-card p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {tPages("filledPositions")}
          </p>
          <p className="mt-1.5 text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {filledCount}
          </p>
        </div>
        <div className="nezam-card p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {tPages("vacantPositions")}
          </p>
          <p className="mt-1.5 text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {vacantCount}
          </p>
        </div>
      </div>

      <div className="nezam-table-wrap">
        <table className="nezam-table">
          <thead>
            <tr>
              <th>{tPages("code")}</th>
              <th>{tPages("position")}</th>
              <th>{tPages("holder")}</th>
              <th>{tApp("status")}</th>
            </tr>
          </thead>
          <tbody>
            {positions.items.length === 0 ? (
              <tr>
                <td colSpan={4}>
                  <EmptyState icon={Users} title={tApp("noData")} hint={tApp("noDataHint")} />
                </td>
              </tr>
            ) : (
              positions.items.map((p) => {
                const holder = p.assignments[0]?.employee;
                return (
                  <tr key={p.id}>
                    <td className="text-xs font-medium text-[var(--text-primary)]">
                      <LtrText>{p.code}</LtrText>
                    </td>
                    <td className="font-medium text-[var(--text-primary)]">
                      {locale === "ar" ? p.titleAr : p.titleEn}
                    </td>
                    <td className="text-[var(--text-secondary)]">
                      {holder
                        ? locale === "ar"
                          ? holder.fullNameAr
                          : holder.fullNameEn
                        : tPages("vacant")}
                    </td>
                    <td>
                      <StatusBadge
                        status={holder ? "OCCUPIED" : "VACANT"}
                        label={
                          holder
                            ? tStatuses("OCCUPIED")
                            : tStatuses("VACANT")
                        }
                      />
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

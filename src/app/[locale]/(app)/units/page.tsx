import { getTranslations } from "next-intl/server";
import { Home } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { listUnits } from "@/modules/assets/assets.service";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText } from "@/components/ui/bidi";

export default async function UnitsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await requireAuthContext();
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.units");
  const tStatuses = await getTranslations("statuses");
  const data = await listUnits(ctx, { page: 1, pageSize: 30 });

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("units")}
        subtitle={tPages("subtitle")}
        count={data.items.length}
        countLabel={tApp("records")}
      />

      <div className="nezam-table-wrap">
        <table className="nezam-table">
          <thead>
            <tr>
              <th>{tPages("code")}</th>
              <th>{tPages("group")}</th>
              <th>{tPages("type")}</th>
              <th>{tApp("status")}</th>
              <th>{tPages("readiness")}</th>
            </tr>
          </thead>
          <tbody>
            {data.items.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <EmptyState icon={Home} title={tApp("noData")} hint={tApp("noDataHint")} />
                </td>
              </tr>
            ) : (
              data.items.map((u) => (
                <tr key={u.id}>
                  <td className="text-xs font-medium text-[var(--text-primary)]">
                    <LtrText>{u.code}</LtrText>
                  </td>
                  <td className="font-medium text-[var(--text-primary)]">
                    {locale === "ar" ? u.unitGroup.nameAr : u.unitGroup.nameEn}
                  </td>
                  <td className="text-xs text-[var(--text-secondary)]">
                    <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 font-medium">
                      {u.unitType.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td>
                    <StatusBadge
                      status={u.status}
                      label={tStatuses.has(u.status) ? tStatuses(u.status) : u.status}
                    />
                  </td>
                  <td>
                    <StatusBadge
                      status={u.readiness}
                      label={tStatuses.has(u.readiness) ? tStatuses(u.readiness) : u.readiness}
                    />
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

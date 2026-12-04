import { getTranslations } from "next-intl/server";
import { ClipboardCheck } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { withDbContext } from "@/lib/db/context";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText } from "@/components/ui/bidi";

export default async function RequestsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await requireAuthContext();
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.requests");
  const tStatuses = await getTranslations("statuses");
  const ownOnly = !ctx.isAdmin && !ctx.roles.includes("SUPERVISOR");

  const items = await withDbContext(
    { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
    async (tx) =>
      tx.request.findMany({
        where: { archivedAt: null, ...(ownOnly ? { requesterId: ctx.userId } : {}) },
        include: { requester: { select: { name: true, nameAr: true, email: true } } },
        orderBy: { createdAt: "desc" },
        take: 30,
      })
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("requests")}
        subtitle={tPages("subtitle")}
        count={items.length}
        countLabel={tApp("records")}
      />

      <div className="nezam-table-wrap">
        <table className="nezam-table">
          <thead>
            <tr>
              <th>{tPages("sequence")}</th>
              <th>{tPages("type")}</th>
              <th>{tPages("requester")}</th>
              <th>{tApp("status")}</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={4}>
                  <EmptyState
                    icon={ClipboardCheck}
                    title={tApp("noData")}
                    hint={tApp("noDataHint")}
                  />
                </td>
              </tr>
            ) : (
              items.map((r) => (
                <tr key={r.id}>
                  <td className="text-xs font-medium text-[var(--text-primary)]">
                    <LtrText>#{r.sequence}</LtrText>
                  </td>
                  <td className="text-xs font-medium text-[var(--text-secondary)]">
                    <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5">
                      {r.type.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td className="font-medium text-[var(--text-primary)]">
                    {locale === "ar" && r.requester.nameAr ? r.requester.nameAr : r.requester.name}
                  </td>
                  <td>
                    <StatusBadge
                      status={r.status}
                      label={tStatuses.has(r.status) ? tStatuses(r.status) : r.status}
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

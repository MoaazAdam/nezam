import { getTranslations } from "next-intl/server";
import { History } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText } from "@/components/ui/bidi";

export default async function AuditPage() {
  const ctx = await requireAuthContext();
  assertAreaAccess(ctx, "admin_system", "read");
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.audit");

  const logs = await withDbContext({ userId: ctx.userId, isAdmin: true }, async (tx) =>
    tx.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 50 })
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("audit")}
        subtitle={tPages("subtitle")}
        count={logs.length}
        countLabel={tApp("records")}
      />

      <div className="nezam-table-wrap">
        <table className="nezam-table">
          <thead>
            <tr>
              <th>{tPages("time")}</th>
              <th>{tPages("action")}</th>
              <th>{tPages("entity")}</th>
              <th>{tPages("ip")}</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan={4}>
                  <EmptyState icon={History} title={tApp("noData")} hint={tApp("noDataHint")} />
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id}>
                  <td className="text-xs text-[var(--text-secondary)]">
                    <LtrText>{l.createdAt.toISOString().replace("T", " ").slice(0, 19)}</LtrText>
                  </td>
                  <td className="text-xs font-semibold text-[var(--text-primary)]">
                    <span className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2 py-0.5">
                      <LtrText>{l.action}</LtrText>
                    </span>
                  </td>
                  <td className="text-xs font-medium text-[var(--text-secondary)]">
                    {l.entityType}
                  </td>
                  <td className="text-xs text-[var(--text-secondary)]">
                    <LtrText>{l.ipAddress ?? "-"}</LtrText>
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

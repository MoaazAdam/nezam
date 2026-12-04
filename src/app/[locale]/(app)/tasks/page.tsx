import { getTranslations } from "next-intl/server";
import { Wrench } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { withDbContext } from "@/lib/db/context";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText } from "@/components/ui/bidi";

export default async function TasksPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await requireAuthContext();
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.tasks");
  const tStatuses = await getTranslations("statuses");
  const tPriorities = await getTranslations("priorities");
  const ownOnly =
    !ctx.isAdmin && !ctx.roles.includes("SUPERVISOR") && !ctx.roles.includes("CLIENT");

  const tasks = await withDbContext(
    { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
    async (tx) =>
      tx.task.findMany({
        where: {
          archivedAt: null,
          ...(ownOnly ? { OR: [{ assigneeId: ctx.userId }, { reportedById: ctx.userId }] } : {}),
        },
        orderBy: { dueAt: "asc" },
        take: 30,
      })
  );

  const now = new Date();

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("tasks")}
        subtitle={tPages("subtitle")}
        count={tasks.length}
        countLabel={tApp("records")}
      />

      <div className="nezam-table-wrap">
        <table className="nezam-table">
          <thead>
            <tr>
              <th>{tPages("title")}</th>
              <th>{tPages("type")}</th>
              <th>{tPages("priority")}</th>
              <th>{tApp("status")}</th>
              <th>{tPages("dueDate")}</th>
            </tr>
          </thead>
          <tbody>
            {tasks.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <EmptyState icon={Wrench} title={tApp("noData")} hint={tApp("noDataHint")} />
                </td>
              </tr>
            ) : (
              tasks.map((t) => {
                const isOverdue =
                  t.dueAt < now &&
                  t.status !== "COMPLETED" &&
                  t.status !== "VERIFIED" &&
                  t.status !== "CANCELLED";
                return (
                  <tr key={t.id}>
                    <td className="font-medium text-[var(--text-primary)]">
                      {locale === "ar" ? t.titleAr : t.titleEn}
                    </td>
                    <td className="text-xs text-[var(--text-secondary)]">
                      <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 font-medium">
                        {t.type.replaceAll("_", " ")}
                      </span>
                    </td>
                    <td>
                      <StatusBadge
                        status={t.priority}
                        label={tPriorities.has(t.priority) ? tPriorities(t.priority) : t.priority}
                      />
                    </td>
                    <td>
                      <StatusBadge
                        status={t.status}
                        label={tStatuses.has(t.status) ? tStatuses(t.status) : t.status}
                      />
                    </td>
                    <td
                      className={`text-xs ${
                        isOverdue
                          ? "font-semibold text-rose-600 dark:text-rose-400"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      <LtrText>{t.dueAt.toISOString().slice(0, 10)}</LtrText>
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

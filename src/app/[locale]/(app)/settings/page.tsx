import { getTranslations } from "next-intl/server";
import { Database, Mail } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { assertAreaAccess } from "@/lib/auth/policy";
import { withDbContext } from "@/lib/db/context";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText } from "@/components/ui/bidi";

export default async function SettingsPage() {
  const ctx = await requireAuthContext();
  assertAreaAccess(ctx, "admin_system", "read");
  const tNav = await getTranslations("nav");
  const tPages = await getTranslations("pages.settings");
  const tStatuses = await getTranslations("statuses");

  const [backups, outbox] = await withDbContext(
    { userId: ctx.userId, isAdmin: true },
    async (tx) => {
      const backupRows = await tx.backupRun.findMany({ orderBy: { startedAt: "desc" }, take: 10 });
      const outboxRows = await tx.emailOutbox.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
      return [backupRows, outboxRows] as const;
    }
  );

  return (
    <div className="space-y-6">
      <PageHeader title={tNav("settings")} subtitle={tPages("subtitle")} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="nezam-card p-5">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
            <Database className="h-4 w-4 text-[var(--accent-teal)]" aria-hidden="true" />
            <span>{tPages("backupsTitle")}</span>
          </h2>
          {backups.length === 0 ? (
            <EmptyState icon={Database} title={tPages("noBackups")} />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] text-xs">
              {backups.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <LtrText className="text-[var(--text-secondary)]">
                    {b.startedAt.toISOString().replace("T", " ").slice(0, 19)}
                  </LtrText>
                  <StatusBadge
                    status={b.status}
                    label={tStatuses.has(b.status) ? tStatuses(b.status) : b.status}
                  />
                  <LtrText className="text-[var(--text-primary)]">
                    {b.sizeBytes ? `${b.sizeBytes} bytes` : "-"}
                  </LtrText>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="nezam-card p-5">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
            <Mail className="h-4 w-4 text-[var(--accent-teal)]" aria-hidden="true" />
            <span>{tNav("outbox")}</span>
          </h2>
          {outbox.length === 0 ? (
            <EmptyState icon={Mail} title={tPages("outboxEmpty")} />
          ) : (
            <div className="space-y-2.5 text-sm">
              {outbox.map((m) => (
                <div
                  key={m.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3"
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                    <LtrText className="text-[var(--text-secondary)]">{m.toEmail}</LtrText>
                    <StatusBadge
                      status={m.status}
                      label={tStatuses.has(m.status) ? tStatuses(m.status) : m.status}
                    />
                  </div>
                  <div className="font-medium text-[var(--text-primary)]">{m.subject}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

import { getTranslations } from "next-intl/server";
import { CalendarClock } from "lucide-react";
import { requireAuthContext } from "@/lib/auth/context";
import { withDbContext } from "@/lib/db/context";
import { Link } from "@/i18n/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText } from "@/components/ui/bidi";

function formatHijri(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(
    locale === "ar" ? "ar-SA-u-ca-islamic-umalqura" : "en-u-ca-islamic-umalqura",
    {
      day: "numeric",
      month: "long",
      year: "numeric",
    }
  ).format(date);
}

export default async function DeadlinesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await requireAuthContext();
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.deadlines");

  const now = new Date();
  const in90Days = new Date(now.getTime() + 90 * 86_400_000);

  const contracts = await withDbContext(
    { userId: ctx.userId, isAdmin: ctx.isAdmin, clientId: ctx.clientId, contractIds: ctx.contractIds },
    async (tx) =>
      tx.contract.findMany({
        where: { status: "ACTIVE", endDate: { gte: now, lte: in90Days }, archivedAt: null },
        orderBy: { endDate: "asc" },
      })
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("deadlines")}
        subtitle={tPages("subtitle")}
        count={contracts.length}
        countLabel={tApp("records")}
      />

      {contracts.length === 0 ? (
        <div className="nezam-card">
          <EmptyState icon={CalendarClock} title={tPages("empty")} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {contracts.map((c) => {
            const days = Math.max(0, Math.ceil((c.endDate.getTime() - now.getTime()) / 86_400_000));
            const urgencyStatus = days <= 14 ? "CRITICAL" : days <= 30 ? "PENDING" : "ACTIVE";
            const urgencyLabel =
              days === 0 ? tPages("dueToday") : tPages("daysLeft", { days });

            return (
              <Link
                key={c.id}
                href={`/contracts/${c.id}`}
                className="nezam-card flex flex-col justify-between gap-3 p-4 transition-colors hover:border-[var(--accent-teal)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-[var(--accent-teal)]">
                      <LtrText>{c.number}</LtrText>
                    </div>
                    <h2 className="font-semibold text-[var(--text-primary)]">
                      {locale === "ar" ? c.titleAr : c.titleEn}
                    </h2>
                  </div>
                  <StatusBadge status={urgencyStatus} label={urgencyLabel} />
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-secondary)]">
                  <span>
                    {tApp("gregorian")}: <LtrText>{c.endDate.toISOString().slice(0, 10)}</LtrText>
                  </span>
                  <span>
                    {tApp("hijri")}: {formatHijri(c.endDate, locale)}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

import { getTranslations } from "next-intl/server";
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileSignature,
  Home,
  Receipt,
  ShieldAlert,
  TrendingUp,
  Users,
} from "lucide-react";
import { requirePageAuth } from "@/lib/auth/context";
import { getDashboardKpis } from "@/modules/reports/kpis.service";
import { Link } from "@/i18n/navigation";
import { KpiAgingChart } from "@/components/dashboard/kpi-charts";
import { PageHeader } from "@/components/ui/page-header";
import { LtrText, MoneyValue } from "@/components/ui/bidi";

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await requirePageAuth(locale);
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tDash = await getTranslations("dashboard");
  const kpis = await getDashboardKpis(ctx);
  const currency = tApp("currency");

  const financialCards = [
    {
      label: tDash("totalInvoiced"),
      value: kpis.totalInvoiced,
      href: "/invoices",
      icon: Receipt,
      tone: "text-[var(--accent-teal)] bg-[var(--accent-teal-soft)]",
      valueClass: "text-[var(--text-primary)]",
    },
    {
      label: tDash("totalCollected"),
      value: kpis.totalCollected,
      href: "/invoices",
      icon: Banknote,
      tone: "text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-950/50",
      valueClass: "text-emerald-600 dark:text-emerald-400",
    },
    {
      label: tDash("totalOverdue"),
      value: kpis.totalOverdue,
      href: "/invoices",
      icon: AlertTriangle,
      tone: "text-rose-600 bg-rose-50 dark:text-rose-400 dark:bg-rose-950/50",
      valueClass: "text-rose-600 dark:text-rose-400",
    },
    {
      label: tDash("totalDeductions"),
      value: kpis.totalDeductions,
      href: "/compliance",
      icon: ShieldAlert,
      tone: "text-amber-600 bg-amber-50 dark:text-amber-400 dark:bg-amber-950/50",
      valueClass: "text-amber-600 dark:text-amber-400",
    },
  ];

  const opsCards = [
    {
      label: tDash("activeContracts"),
      value: kpis.activeContracts,
      href: "/contracts",
      icon: FileSignature,
      pct: null as number | null,
    },
    {
      label: tDash("expiring30d"),
      value: kpis.expiringContracts30d,
      href: "/deadlines",
      icon: CalendarClock,
      pct: null as number | null,
    },
    {
      label: tDash("positionFillRate"),
      value: `${kpis.positionFillRatePct}%`,
      href: "/hr",
      icon: Users,
      pct: Number(kpis.positionFillRatePct),
    },
    {
      label: tDash("unitOccupancy"),
      value: `${kpis.unitOccupancyRatePct}%`,
      href: "/units",
      icon: Home,
      pct: Number(kpis.unitOccupancyRatePct),
    },
    {
      label: tDash("waitingList"),
      value: kpis.waitingListSize,
      href: "/requests",
      icon: ClipboardList,
      pct: null as number | null,
    },
    {
      label: tDash("tasksSla"),
      value: `${kpis.tasksCompletedWithinSlaPct}%`,
      href: "/tasks",
      icon: CheckCircle2,
      pct: Number(kpis.tasksCompletedWithinSlaPct),
    },
  ];

  const agingData = [
    { bucket: tDash("bucket0to30"), amount: Number(kpis.aging.days0to30) },
    { bucket: tDash("bucket31to60"), amount: Number(kpis.aging.days31to60) },
    { bucket: tDash("bucket61to90"), amount: Number(kpis.aging.days61to90) },
    { bucket: tDash("bucket90Plus"), amount: Number(kpis.aging.days90Plus) },
  ];

  return (
    <div className="space-y-8">
      <PageHeader title={tNav("dashboard")} subtitle={tDash("subtitle")} />

      <section className="space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
          <TrendingUp className="h-3.5 w-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
          <h2>{tDash("financialSection")}</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {financialCards.map((c) => {
            const Icon = c.icon;
            return (
              <Link
                key={c.label}
                href={c.href}
                className="nezam-card group flex items-start justify-between p-4 transition-all hover:border-[var(--accent-teal)]"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--text-secondary)]">{c.label}</p>
                  <p className={`mt-2 text-xl font-bold ${c.valueClass}`}>
                    <MoneyValue value={c.value} currency={currency} />
                  </p>
                </div>
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${c.tone}`}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
          {tDash("operationsSection")}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {opsCards.map((c) => {
            const Icon = c.icon;
            return (
              <Link
                key={c.label}
                href={c.href}
                className="nezam-card flex flex-col justify-between p-4 transition-all hover:border-[var(--accent-teal)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--text-secondary)]">{c.label}</p>
                    <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
                      <LtrText>{c.value}</LtrText>
                    </p>
                  </div>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-muted)] text-[var(--accent-teal)]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
                {c.pct !== null && (
                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent-teal)] transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, c.pct))}%` }}
                    />
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      </section>

      <section className="nezam-card p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {tDash("invoiceAging")}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">{tDash("invoiceAgingDesc")}</p>
          </div>
        </div>
        <KpiAgingChart data={agingData} currency={currency} />
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-4">
          {agingData.map((b) => (
            <div key={b.bucket} className="rounded-lg bg-[var(--bg-muted)]/60 px-3 py-2">
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">{b.bucket}</div>
              <div className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                <MoneyValue value={b.amount} currency={currency} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

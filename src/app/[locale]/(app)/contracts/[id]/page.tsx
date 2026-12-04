import { getTranslations } from "next-intl/server";
import { ArrowLeft, ArrowRight, FileText } from "lucide-react";
import { getContractById } from "@/modules/contracts/contracts.service";
import { requireAuthContext } from "@/lib/auth/context";
import { Link } from "@/i18n/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { LtrText, MoneyValue } from "@/components/ui/bidi";

export default async function ContractDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const ctx = await requireAuthContext();
  const contract = await getContractById(ctx, id);
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.contracts");
  const tStatuses = await getTranslations("statuses");
  const currency = tApp("currency");
  const statusLabel = tStatuses.has(contract.status)
    ? tStatuses(contract.status)
    : contract.status;
  const BackArrow = locale === "ar" ? ArrowRight : ArrowLeft;

  return (
    <div className="space-y-6">
      <div className="space-y-2 border-b border-[var(--border-subtle)] pb-4">
        <Link
          href="/contracts"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-teal)] hover:underline"
        >
          <BackArrow className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{tPages("backToContracts")}</span>
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">
            {locale === "ar" ? contract.titleAr : contract.titleEn}
          </h1>
          <StatusBadge status={contract.status} label={statusLabel} />
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
          <span>
            {tPages("number")}: <LtrText className="font-semibold text-[var(--text-primary)]">{contract.number}</LtrText>
          </span>
          <span>
            {tPages("value")}: <MoneyValue value={contract.value} currency={currency} className="font-semibold text-[var(--text-primary)]" />
          </span>
          <span>
            {tPages("period")}:{" "}
            <LtrText>
              {contract.startDate.toISOString().slice(0, 10)} →{" "}
              {contract.endDate.toISOString().slice(0, 10)}
            </LtrText>
          </span>
        </div>
      </div>

      <section className="nezam-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
            <FileText className="h-4 w-4 text-[var(--accent-teal)]" aria-hidden="true" />
            <span>
              {tPages("clauses")} ({contract.clauses.length})
            </span>
          </h2>
        </div>
        <ul className="space-y-2.5 text-sm">
          {contract.clauses.map((cl) => (
            <li
              key={cl.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 px-4 py-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-[var(--bg-muted)] px-2 py-0.5 text-xs font-semibold text-[var(--text-primary)]">
                  <LtrText>{cl.code}</LtrText>
                </span>
                <span className="text-xs text-[var(--text-secondary)]">
                  <LtrText>v{cl.versionNumber}</LtrText>
                </span>
                <span className="font-medium text-[var(--text-primary)]">
                  {locale === "ar" ? cl.titleAr : cl.titleEn}
                </span>
              </div>
              <StatusBadge
                status={cl.isCurrent ? "ACTIVE" : "CLOSED"}
                label={cl.isCurrent ? tPages("current") : tPages("historical")}
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

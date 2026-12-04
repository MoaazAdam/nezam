import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { LanguageToggle } from "@/components/layout/language-toggle";
import { ThemeToggle } from "@/components/layout/theme-toggle";

export default async function PrivacyPage() {
  const t = await getTranslations("privacy");

  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">{t("title")}</h1>
        <div className="flex items-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </div>
      <div className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>{t("intro")}</p>
        <p>{t("dataCollection")}</p>
        <p>{t("security")}</p>
        <p className="rounded-md bg-[var(--bg-muted)] p-3 font-medium text-[var(--text-primary)]">
          {t("demoNotice")}
        </p>
      </div>
      <div className="mt-6">
        <Link
          href="/login"
          className="text-sm font-medium text-[var(--accent-teal)] hover:underline"
        >
          {t("backToLogin")}
        </Link>
      </div>
    </main>
  );
}

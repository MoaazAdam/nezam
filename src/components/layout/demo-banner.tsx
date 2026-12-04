import { useTranslations } from "next-intl";

export function DemoBanner({ enabled }: { enabled: boolean }) {
  const t = useTranslations("app");
  if (!enabled) return null;

  return (
    <div
      role="status"
      className="border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-center text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
    >
      {t("demoBanner")}
    </div>
  );
}

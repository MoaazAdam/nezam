import type { ReactNode } from "react";

export function PageHeader({
  title,
  subtitle,
  count,
  countLabel,
  actions,
}: {
  title: string;
  subtitle?: string;
  count?: number;
  countLabel?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">{title}</h1>
          {typeof count === "number" && (
            <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] tabular-nums">
              {count.toLocaleString("en-US")}
              {countLabel ? ` ${countLabel}` : ""}
            </span>
          )}
        </div>
        {subtitle && <p className="text-sm text-[var(--text-secondary)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

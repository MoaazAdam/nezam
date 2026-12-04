import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Wraps LTR identifiers (codes, numbers, dates, emails) inside an RTL or LTR table cell
 * WITHOUT setting `dir="ltr"` on the `<td>` itself, so `text-start` alignment always
 * matches the column header in both Arabic (RTL) and English (LTR).
 */
export function LtrText({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <bdi dir="ltr" className={cn("inline-block font-mono tabular-nums", className)}>
      {children}
    </bdi>
  );
}

export function formatAmount(value: number | string | { toString(): string }): string {
  const num = typeof value === "number" ? value : Number(value.toString());
  if (!Number.isFinite(num)) return String(value);
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num);
}

export function MoneyValue({
  value,
  currency = "EGP",
  className,
}: {
  value: number | string | { toString(): string };
  currency?: string;
  className?: string;
}) {
  return (
    <bdi dir="ltr" className={cn("inline-block font-mono tabular-nums", className)}>
      {formatAmount(value)} {currency}
    </bdi>
  );
}

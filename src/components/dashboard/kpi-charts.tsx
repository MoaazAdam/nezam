"use client";

import dynamic from "next/dynamic";

const KpiAgingBar = dynamic(() => import("./kpi-aging-bar"), {
  ssr: false,
  loading: () => <div className="h-72 w-full animate-pulse rounded-lg bg-[var(--bg-muted)]" />,
});

export function KpiAgingChart({
  data,
  currency,
}: {
  data: Array<{ bucket: string; amount: number }>;
  currency: string;
}) {
  return <KpiAgingBar data={data} currency={currency} />;
}

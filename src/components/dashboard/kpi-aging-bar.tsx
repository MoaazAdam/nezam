"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export default function KpiAgingBar({
  data,
  currency,
}: {
  data: Array<{ bucket: string; amount: number }>;
  currency: string;
}) {
  return (
    <div className="h-72 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 16, left: 8, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-subtle)" />
          <XAxis
            dataKey="bucket"
            fontSize={12}
            tickLine={false}
            axisLine={{ stroke: "var(--border-subtle)" }}
            tick={{ fill: "var(--text-secondary)" }}
          />
          <YAxis
            fontSize={12}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--text-secondary)" }}
            tickFormatter={(v: number) =>
              v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
            }
          />
          <Tooltip
            cursor={{ fill: "var(--bg-muted)", opacity: 0.5 }}
            contentStyle={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              borderRadius: "0.5rem",
              color: "var(--text-primary)",
              fontSize: "12px",
            }}
            formatter={(value) => [
              `${new Intl.NumberFormat("en-US").format(Number(value ?? 0))} ${currency}`,
              "",
            ]}
          />
          <Bar
            dataKey="amount"
            fill="var(--accent-teal)"
            radius={[6, 6, 0, 0]}
            maxBarSize={56}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

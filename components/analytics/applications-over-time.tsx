"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SeriesPoint } from "@/lib/analytics";
import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { GlassCard } from "@/components/glass/glass-card";

export function ApplicationsOverTime({ data, range }: { data: SeriesPoint[]; range: string }) {
  const total = data.reduce((s, p) => s + p.count, 0);
  const peak = data.reduce<SeriesPoint | null>((best, p) => (!best || p.count > best.count ? p : best), null);
  // Screen readers get the chart's takeaway rather than hundreds of SVG nodes.
  const summary =
    total === 0
      ? `No applications in ${range}.`
      : `${total} application${total === 1 ? "" : "s"} in ${range}. Busiest: ${peak?.label}, ${peak?.count}.`;
  return (
    <GlassCard className="overflow-hidden p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Applications over time
          </p>
          <p className="mt-1 text-2xl font-medium tracking-tight">
            {total} <span className="text-sm font-normal text-muted-foreground">in {range}</span>
          </p>
        </div>
      </div>
      <div className="relative h-64 w-full" role="img" aria-label={summary}>
        {total === 0 && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 text-center">
            {range === "all time" ? (
              <>
                <p className="text-sm font-medium">No applications yet</p>
                <p className="text-sm text-muted-foreground">Log one and it shows up here.</p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium">No applications in {range}</p>
                <p className="text-sm text-muted-foreground">Choose a longer range to see your history.</p>
              </>
            )}
          </div>
        )}
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 5, right: 0, bottom: 0, left: -20 }}>
            <defs>
              <linearGradient id="appAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--foreground))" stopOpacity={0.45} />
                <stop offset="100%" stopColor="hsl(var(--foreground))" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              fontSize={11}
              tick={{ fill: "hsl(var(--muted-foreground))" }}
              minTickGap={20}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              fontSize={11}
              tick={{ fill: "hsl(var(--muted-foreground))" }}
              allowDecimals={false}
            />
            <Tooltip
              cursor={{ stroke: "hsl(var(--foreground))", strokeOpacity: 0.15 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0]!.payload as SeriesPoint;
                return (
                  <ChartTooltip
                    label={p.label}
                    value={`${p.count} application${p.count === 1 ? "" : "s"}`}
                  />
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="count"
              stroke="hsl(var(--foreground))"
              strokeWidth={2}
              fill="url(#appAreaFill)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </GlassCard>
  );
}

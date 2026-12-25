"use client";

import { GlassCard } from "@/components/glass/glass-card";
import { STATUS_LABELS, statusColor } from "@/components/applications/status-pill";
import { stageTimeLabel, type StageTime } from "@/lib/analytics";

export function StageTimes({ stages }: { stages: StageTime[] }) {
  const max = Math.max(...stages.map((stage) => stage.medianDays), 1);

  return (
    <GlassCard className="p-6">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
        Typical time in each stage
      </p>
      {stages.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          Once a company moves an application on, you&apos;ll see how long it took.
        </p>
      ) : (
        <>
          <div className="mt-5 space-y-3">
            {stages.map((stage) => (
              <div key={stage.status} className="space-y-1.5">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium tracking-tight">{STATUS_LABELS[stage.status]}</span>
                  <span className="text-muted-foreground">
                    {stageTimeLabel(stage.medianDays)}
                    <span className="ml-2 text-xs">
                      from {stage.count} application{stage.count === 1 ? "" : "s"}
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.05]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(2, (stage.medianDays / max) * 100)}%`,
                      background: statusColor(stage.status),
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Half moved on sooner, half later. Applications still waiting or ghosted aren&apos;t
            counted.
          </p>
        </>
      )}
    </GlassCard>
  );
}

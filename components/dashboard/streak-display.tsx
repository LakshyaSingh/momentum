"use client";

import { Flame } from "lucide-react";
import { AnimatedNumber } from "./animated-number";
import { GlassCard } from "@/components/glass/glass-card";
import { streakMessage } from "@/lib/streak-message";
import { usePendingCount } from "@/components/applications/optimistic-applications";

export function StreakDisplay({
  current: confirmedCurrent,
  longest: confirmedLongest,
  appliedToday,
  dayOffToday,
}: {
  current: number;
  longest: number;
  /** Confirmed count for today; the first application of the day extends the streak. */
  appliedToday: number;
  dayOffToday: boolean;
}) {
  const pendingToday = usePendingCount("today");
  const startsToday = appliedToday === 0 && pendingToday > 0;
  const current = confirmedCurrent + (startsToday ? 1 : 0);
  const longest = Math.max(confirmedLongest, current);
  return (
    <GlassCard className="relative overflow-hidden p-6">
      {current > 0 && (
        <div
          aria-hidden
          className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-orange-500/20 opacity-60 blur-3xl"
        />
      )}
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Current streak
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <AnimatedNumber value={current} className="text-display-md font-semibold tracking-tighter" />
            <span className="text-sm text-muted-foreground">{current === 1 ? "day" : "days"}</span>
          </div>
        </div>
        <div className="flex size-12 items-center justify-center rounded-2xl bg-orange-500/10 ring-1 ring-orange-500/20">
          <Flame className="size-6 text-orange-500" />
        </div>
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        {streakMessage({
          current,
          longest,
          resting: dayOffToday && appliedToday + pendingToday === 0,
        })}
      </p>
    </GlassCard>
  );
}

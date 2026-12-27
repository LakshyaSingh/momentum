import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { hasNothingLogged, WELCOME_COOKIE, welcomeCookie } from "@/lib/welcome";
import { RememberWelcome } from "@/components/welcome/remember-welcome";
import { prisma } from "@/lib/prisma";
import { getDashboardSnapshot } from "@/lib/dashboard-data";
import { QueueReminder } from "@/components/dashboard/queue-reminder";
import { daysWaiting } from "@/lib/queued-jobs";
import { weekSeriesFromDailyCounts } from "@/lib/streak";
import { greetingForTimezone } from "@/lib/timezone";
import { GlassCard } from "@/components/glass/glass-card";
import { DailyGoal } from "@/components/dashboard/daily-goal";
import { StreakDisplay } from "@/components/dashboard/streak-display";
import { WeekSparkline } from "@/components/dashboard/week-sparkline";
import { RecentApplications } from "@/components/dashboard/recent-applications";
import { QuickAdd } from "@/components/applications/quick-add";
import { LiveCount } from "@/components/dashboard/live-count";
import { ScrollReveal } from "@/components/motion/scroll-reveal";
import type { SessionUser } from "@/lib/auth";
import { DeclarativeGlassSceneRegistration } from "@/components/glass/declarative-glass-scene";
import { DashboardGlassScene } from "@/components/dashboard/dashboard-glass-scene";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireUser();
  const welcomed = (await cookies()).get(WELCOME_COOKIE)?.value === user.id;
  if (!welcomed && (await hasNothingLogged(user.id))) redirect("/welcome");
  const timeZone = user.timezone || "UTC";
  const firstName = user.name?.split(" ")[0] ?? "you";

  return (
    <div className="space-y-8">
      {!welcomed && (
        <RememberWelcome cookie={welcomeCookie(user.id)} />
      )}
      <header className="space-y-2">
        <p className="text-sm text-muted-foreground">{greetingForTimezone(timeZone)},</p>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-display-lg font-semibold tracking-tighter">{firstName}.</h1>
          <QuickAdd />
        </div>
      </header>

      <Suspense fallback={<DashboardBodySkeleton />}>
        <DashboardBody
          user={user}
          greeting={greetingForTimezone(timeZone)}
          firstName={firstName}
        />
      </Suspense>
    </div>
  );
}

async function DashboardBody({
  user,
  greeting,
  firstName,
}: {
  user: SessionUser;
  greeting: string;
  firstName: string;
}) {
  const timeZone = user.timezone || "UTC";
  // Queued jobs are read outside `getDashboardSnapshot` on purpose. That
  // snapshot is cached against `applicationStatsTag`, so folding the queue into
  // it would force every queue mutation to throw away correct application
  // metrics. The page is already force-dynamic, so one uncached query is cheap.
  const [snapshot, queued] = await Promise.all([
    getDashboardSnapshot(user.id, timeZone),
    prisma.queuedJob.aggregate({
      where: { userId: user.id },
      _count: true,
      _min: { createdAt: true },
    }),
  ]);
  const oldestQueuedAt = queued._min.createdAt;
  const days = weekSeriesFromDailyCounts(snapshot.streaks.dailyCounts, timeZone, 7);
  const { streaks, totalAll, recentRows, weekTotal } = snapshot;

  return (
    <>
      <DeclarativeGlassSceneRegistration id="dashboard">
        <DashboardGlassScene
          greeting={greeting}
          firstName={firstName}
          today={streaks.appliedToday}
          goal={user.dailyGoal}
          currentStreak={streaks.current}
          longestStreak={streaks.longest}
          resting={streaks.dayOffToday && streaks.appliedToday === 0}
          totalAll={totalAll}
          weekTotal={weekTotal}
          days={days}
          recentRows={recentRows}
        />
      </DeclarativeGlassSceneRegistration>
      <QueueReminder
        count={queued._count}
        oldestDays={oldestQueuedAt ? daysWaiting(oldestQueuedAt.toISOString()) : 0}
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <GlassCard panel className="flex flex-col items-center justify-center px-6 py-10 md:col-span-1">
          <DailyGoal today={streaks.appliedToday} goal={user.dailyGoal} />
        </GlassCard>
        <div className="grid grid-cols-1 gap-4 md:col-span-2">
          <StreakDisplay
            current={streaks.current}
            longest={streaks.longest}
            appliedToday={streaks.appliedToday}
            dayOffToday={streaks.dayOffToday}
          />
          <StatTile label="All time" value={totalAll} />
        </div>
      </div>

      <ScrollReveal>
        <GlassCard className="p-6">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">Last 7 days</h2>
              <p className="mt-1 text-xl font-medium tracking-tight">
                <LiveCount
                  value={weekTotal}
                  scope="week"
                  unit={[" application", " applications"]}
                  animated={false}
                />
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              Best: {Math.max(...days.map((d) => d.count))} in a day
            </p>
          </div>
          <WeekSparkline series={days} />
        </GlassCard>
      </ScrollReveal>

      <ScrollReveal>
        <RecentApplications rows={recentRows} />
      </ScrollReveal>
    </>
  );
}

function DashboardBodySkeleton() {
  return (
    <div className="space-y-8 animate-pulse">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="h-48 rounded-3xl bg-muted/35 md:col-span-1" />
        <div className="grid gap-4 md:col-span-2">
          <div className="h-28 rounded-3xl bg-muted/35" />
          <div className="h-24 rounded-3xl bg-muted/30" />
        </div>
      </div>
      <div className="h-56 rounded-3xl bg-muted/30" />
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <GlassCard className="p-5">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">{label}</p>
      <div className="mt-2 flex items-baseline gap-2">
        <LiveCount
          value={value}
          scope="all"
          unit={["application", "applications"]}
          className="text-display-md font-semibold tracking-tighter"
          labelClassName="text-sm text-muted-foreground"
        />
      </div>
    </GlassCard>
  );
}

import { unstable_cache } from "next/cache";
import { prisma, type Db } from "@/lib/prisma";
import {
  applicationStatsTag,
  type StreakInfo,
  streakInfoFromDailyCounts,
  weekSeriesFromDailyCounts,
} from "@/lib/streak";
import {
  dailyCountsFromRows,
  dailyCountsQuery,
  loadDailyCountsFromApplications,
  totalApplicationsFromDailyCounts,
} from "@/lib/application-stats";
import { dayOffKeys, daysOffQuery } from "@/lib/days-off";
import type { ApplicationRow } from "@/components/applications/data-table";
import { toApplicationRow } from "@/lib/applications-list";

export type DashboardSnapshot = {
  streaks: StreakInfo;
  totalAll: number;
  recentRows: ApplicationRow[];
  weekTotal: number;
};

/**
 * The cached part holds only data that does not depend on the date. Today's
 * count, the streak and the week total are derived per request below: a copy
 * that baked them in would keep showing yesterday as today for up to two cache
 * lifetimes after midnight (the first read past expiry still serves the stale
 * entry while it refreshes in the background).
 */
type DashboardData = {
  dailyCounts: Record<string, number>;
  daysOff: string[];
  recentRows: ApplicationRow[];
};

export async function loadDashboardData(
  userId: string,
  timeZone: string,
  db: Db = prisma,
): Promise<DashboardData> {
  const findRecent = () =>
    db.application.findMany({
      where: { userId },
      orderBy: { applicationDate: "desc" },
      take: 6,
    });

  // Read daily counts directly rather than through the cached streak helpers:
  // nesting one `unstable_cache` inside another is unsupported in Next.js, and
  // the inner entry would keep its own lifetime, so a tag revalidation could
  // refresh this snapshot while the inner counts stayed stale.
  //
  // Batched so both share one set of transaction round trips. One failure fails
  // the whole batch, so the fallback re-reads the recent rows as well.
  try {
    const [countRows, recent, daysOff] = await db.$transaction([
      dailyCountsQuery(userId, timeZone, db),
      findRecent(),
      daysOffQuery(userId, db),
    ]);
    return {
      dailyCounts: dailyCountsFromRows(countRows),
      daysOff: dayOffKeys(daysOff),
      recentRows: recent.map(toApplicationRow),
    };
  } catch (error) {
    console.error("Dashboard batch failed, falling back", error);
    const dailyCounts = await loadDailyCountsFromApplications(userId, timeZone);
    const recent = await findRecent();
    const daysOff = dayOffKeys(await daysOffQuery(userId, db));
    return { dailyCounts, daysOff, recentRows: recent.map(toApplicationRow) };
  }
}

const STATS_CACHE_SECONDS = 300;

export async function getDashboardSnapshot(
  userId: string,
  timezone: string,
): Promise<DashboardSnapshot> {
  const timeZone = timezone || "UTC";

  const { dailyCounts, daysOff, recentRows } = await unstable_cache(
    () => loadDashboardData(userId, timeZone),
    ["dashboard-data-v2", userId, timeZone],
    {
      revalidate: STATS_CACHE_SECONDS,
      tags: [applicationStatsTag(userId)],
    },
  )();

  const weekTotal = weekSeriesFromDailyCounts(dailyCounts, timeZone, 7).reduce(
    (sum, day) => sum + day.count,
    0,
  );

  return {
    streaks: streakInfoFromDailyCounts(dailyCounts, timeZone, daysOff),
    totalAll: totalApplicationsFromDailyCounts(dailyCounts),
    recentRows,
    weekTotal,
  };
}

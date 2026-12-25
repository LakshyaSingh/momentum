import { cache } from "react";
import { unstable_cache } from "next/cache";
import {
  dailyCountsFromRows,
  dailyCountsQuery,
  loadDailyCountsFromApplications,
} from "@/lib/application-stats";
import { dayOffKeys, daysOffQuery } from "@/lib/days-off";
import { prisma } from "@/lib/prisma";
import {
  addCalendarDaysToKey,
  isoDateKeyInTimezone,
  lastNDaysInTimezone,
} from "@/lib/utils";

export type StreakInfo = {
  current: number;
  longest: number;
  appliedToday: number;
  dayOffToday: boolean;
  daysOff: string[];
  dailyCounts: Record<string, number>;
};

export const STREAK_MILESTONES = [3, 7, 14, 30, 100] as const;
export type StreakMilestone = (typeof STREAK_MILESTONES)[number];

const STATS_CACHE_SECONDS = 300;

export function applicationStatsTag(userId: string) {
  return `application-stats-${userId}`;
}

/** Returns the highest milestone reached at exactly this streak count, else null. */
export function milestoneFor(streak: number): StreakMilestone | null {
  if (streak === 100) return 100;
  if (streak === 30) return 30;
  if (streak === 14) return 14;
  if (streak === 7) return 7;
  if (streak === 3) return 3;
  return null;
}

const NO_DAYS_OFF: ReadonlySet<string> = new Set();

/**
 * Walk back day-by-day from "today" and count the days
 * that contain at least one application. The first gap (a day with zero
 * applications, allowing today itself to be empty) breaks the streak. A planned
 * day off is stepped over: it does not break the streak, and it only counts if
 * the user applied anyway.
 */
export function computeCurrentStreak(
  appliedDateKeys: Set<string>,
  todayKey: string,
  daysOff: ReadonlySet<string> = NO_DAYS_OFF,
): number {
  let streak = 0;
  let cursor = todayKey;

  if (!appliedDateKeys.has(cursor)) {
    cursor = addCalendarDaysToKey(cursor, -1);
  }

  while (appliedDateKeys.has(cursor) || daysOff.has(cursor)) {
    if (appliedDateKeys.has(cursor)) streak += 1;
    cursor = addCalendarDaysToKey(cursor, -1);
  }
  return streak;
}

export function computeLongestStreak(
  appliedDateKeys: Set<string>,
  daysOff: ReadonlySet<string> = NO_DAYS_OFF,
): number {
  let longest = 0;
  let run = 0;
  let previous: string | null = null;

  for (const key of [...appliedDateKeys].sort()) {
    let next: string | null = previous && addCalendarDaysToKey(previous, 1);
    while (next && next < key && daysOff.has(next)) next = addCalendarDaysToKey(next, 1);
    run = next === key ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = key;
  }
  return longest;
}

/** What every streak is derived from. Date-independent, so safe to cache. */
type StreakData = { dailyCounts: Record<string, number>; daysOff: string[] };

async function fetchStreakData(userId: string, timeZone: string): Promise<StreakData> {
  try {
    const [counts, daysOff] = await prisma.$transaction([
      dailyCountsQuery(userId, timeZone),
      daysOffQuery(userId),
    ]);
    return { dailyCounts: dailyCountsFromRows(counts), daysOff: dayOffKeys(daysOff) };
  } catch (error) {
    console.error("Streak query failed, falling back", error);
    const dailyCounts = await loadDailyCountsFromApplications(userId, timeZone);
    return { dailyCounts, daysOff: dayOffKeys(await daysOffQuery(userId)) };
  }
}

function getCachedStreakData(userId: string, timeZone: string) {
  return unstable_cache(
    () => fetchStreakData(userId, timeZone),
    ["streak-data", userId, timeZone],
    {
      revalidate: STATS_CACHE_SECONDS,
      tags: [applicationStatsTag(userId)],
    },
  )();
}

export function weekSeriesFromDailyCounts(
  dailyCounts: Record<string, number>,
  timeZone: string,
  days = 7,
) {
  const weekKeys = lastNDaysInTimezone(days, timeZone);
  return weekKeys.map((key) => ({
    date: new Date(`${key}T12:00:00.000Z`),
    count: dailyCounts[key] ?? 0,
    key,
  }));
}

/**
 * Everything here that depends on "today" is derived per call. Never cache the
 * result: a copy computed before midnight keeps yesterday as today.
 */
export function streakInfoFromDailyCounts(
  dailyCounts: Record<string, number>,
  timeZone: string,
  daysOff: string[],
): StreakInfo {
  const off = new Set(daysOff);
  const keys = new Set(Object.keys(dailyCounts));
  const todayKey = isoDateKeyInTimezone(new Date(), timeZone);

  return {
    current: computeCurrentStreak(keys, todayKey, off),
    longest: computeLongestStreak(keys, off),
    appliedToday: dailyCounts[todayKey] ?? 0,
    dayOffToday: off.has(todayKey),
    daysOff,
    dailyCounts,
  };
}

async function computeStreaksUncached(userId: string, timezone: string): Promise<StreakInfo> {
  const timeZone = timezone || "UTC";
  const { dailyCounts, daysOff } = await fetchStreakData(userId, timeZone);
  return streakInfoFromDailyCounts(dailyCounts, timeZone, daysOff);
}

export const computeStreaksForUser = cache(
  async (userId: string, timezone: string): Promise<StreakInfo> => {
    const timeZone = timezone || "UTC";
    const { dailyCounts, daysOff } = await getCachedStreakData(userId, timeZone);
    return streakInfoFromDailyCounts(dailyCounts, timeZone, daysOff);
  },
);

/** Uncached streak read for mutations in the same request. */
export { computeStreaksUncached };

import type { DayOff } from "@prisma/client";
import { prisma, type Db } from "@/lib/prisma";
import { addCalendarDaysToKey } from "@/lib/utils";

/** Longest single break. Also bounds how far a range expands into days. */
export const MAX_DAYS_OFF_LENGTH = 92;

type Range = Pick<DayOff, "startDate" | "endDate">;

/** `@db.Date` columns arrive as midnight UTC, so the UTC date is the stored day. */
export const dayOffKey = (date: Date) => date.toISOString().slice(0, 10);

/** Unawaited, so it can join a batched `$transaction`. */
export function daysOffQuery(userId: string, db: Db = prisma) {
  return db.dayOff.findMany({
    where: { userId },
    orderBy: { startDate: "asc" },
    select: { startDate: true, endDate: true },
  });
}

/** Every day covered by the ranges, as YYYY-MM-DD keys. */
export function dayOffKeys(ranges: Range[]): string[] {
  const keys = new Set<string>();
  for (const { startDate, endDate } of ranges) {
    const last = dayOffKey(endDate);
    let key = dayOffKey(startDate);
    for (let i = 0; key <= last && i < MAX_DAYS_OFF_LENGTH; i++) {
      keys.add(key);
      key = addCalendarDaysToKey(key, 1);
    }
  }
  return [...keys];
}

import type { ApplicationStatus } from "@prisma/client";
import { isoDateKeyInTimezone, noonInTimezone } from "@/lib/utils";

/**
 * Placing status changes in time.
 *
 * The user gives a day, not a moment, but the timeline needs an order. These
 * rules pick a moment on that day which keeps the order sensible.
 */

export type HistoryEvent = { id: string; status: ApplicationStatus; occurredAt: Date };

const STEP_MS = 1000;

/** The status an application is in: that of its latest event. */
export function latestEvent<T extends HistoryEvent>(events: T[]): T | undefined {
  return events.reduce<T | undefined>(
    (latest, event) => (!latest || event.occurredAt >= latest.occurredAt ? event : latest),
    undefined,
  );
}

/** A moment after everything already in the history, for a change happening now. */
export function nowAfter(events: HistoryEvent[], now = new Date()): Date {
  const last = latestEvent(events)?.occurredAt.getTime() ?? 0;
  // Applications are dated noon, so one logged in the morning is "later" than
  // a change made minutes afterwards.
  return new Date(Math.max(now.getTime(), last + STEP_MS));
}

/**
 * A moment on `day` for a status, given the other events. Goes after anything
 * else that day, except Applied, which always comes first. Null when the day
 * has not happened yet.
 */
export function placeOnDay(
  day: string,
  status: ApplicationStatus,
  others: HistoryEvent[],
  timeZone: string,
  now = new Date(),
): Date | null {
  const today = isoDateKeyInTimezone(now, timeZone);
  if (day > today) return null;

  const noon = noonInTimezone(day, timeZone).getTime();
  const sameDay = others
    .filter((event) => isoDateKeyInTimezone(event.occurredAt, timeZone) === day)
    .map((event) => event.occurredAt.getTime());
  if (sameDay.length === 0) return new Date(noon);
  return new Date(
    status === "APPLIED"
      ? Math.min(noon, ...sameDay.map((at) => at - STEP_MS))
      : Math.max(noon, ...sameDay.map((at) => at + STEP_MS)),
  );
}

import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(date: Date | string | null | undefined, opts?: Intl.DateTimeFormatOptions) {
  if (!date) return "-";
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...opts,
  }).format(d);
}

export function formatRelative(date: Date | string | null | undefined) {
  if (!date) return "-";
  const d = typeof date === "string" ? new Date(date) : date;
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return formatDate(d);
}

export function isoDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * The value of an `<input type="date">` as a Date, at noon in the browser's
 * timezone. `new Date("2026-12-20")` is midnight UTC, which is still the 19th
 * everywhere in the Americas, so the day the user picked was not the day saved.
 */
export function dateFromInputValue(value: string): Date {
  return new Date(`${value}T12:00:00`);
}

// Building a formatter is far slower than using one, and analytics needs a key
// for every application.
const dateKeyFormatters = new Map<string, Intl.DateTimeFormat>();

/** Calendar date (YYYY-MM-DD) for an instant in a specific IANA timezone. */
export function isoDateKeyInTimezone(date: Date, timeZone: string): string {
  let formatter = dateKeyFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dateKeyFormatters.set(timeZone, formatter);
  }
  return formatter.format(date);
}

/** Noon on a calendar day (YYYY-MM-DD) in a specific IANA timezone. */
export function noonInTimezone(key: string, timeZone: string): Date {
  const guess = new Date(`${key}T12:00:00.000Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(guess);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const local = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"));
  return new Date(guess.getTime() - (local - guess.getTime()));
}

export const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** A date typed by a person or an agent: a bare day means that day in `timeZone`. */
export function parseDateInTimezone(value: string, timeZone: string): Date {
  const trimmed = value.trim();
  return DATE_KEY.test(trimmed) ? noonInTimezone(trimmed, timeZone) : new Date(trimmed);
}

/** Step a YYYY-MM-DD key forward/back by whole calendar days. */
export function addCalendarDaysToKey(key: string, delta: number): string {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/** Last N calendar days ending today, oldest first, in the given timezone. */
export function lastNDaysInTimezone(n: number, timeZone: string): string[] {
  const today = isoDateKeyInTimezone(new Date(), timeZone);
  return Array.from({ length: n }, (_, i) => addCalendarDaysToKey(today, i - (n - 1)));
}

export function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

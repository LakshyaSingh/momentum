import assert from "node:assert/strict";
import type { ApplicationStatus } from "@prisma/client";
import { computeCurrentStreak, computeLongestStreak } from "@/lib/streak";
import { dayOffKeys } from "@/lib/days-off";
import { isoDateKeyInTimezone } from "@/lib/utils";
import { latestEvent, nowAfter, placeOnDay } from "./status-history";

const TZ = "America/Los_Angeles";
const now = new Date("2026-08-10T03:00:00Z"); // still Aug 9 in Los Angeles
const event = (status: ApplicationStatus, at: string) => ({
  id: at,
  status,
  occurredAt: new Date(at),
});
const applied = event("APPLIED", "2026-08-01T19:00:00Z");
const screen = event("RECRUITER_SCREEN", "2026-08-05T19:00:00Z");

assert.equal(latestEvent([screen, applied]), screen);
assert.equal(latestEvent([]), undefined);

// An application dated noon today still comes before a change made this morning.
const noon = event("APPLIED", "2026-08-10T19:00:00Z");
assert.ok(nowAfter([noon], now) > noon.occurredAt);
assert.equal(nowAfter([applied], now).getTime(), now.getTime());

const place = (day: string, status: ApplicationStatus, others = [applied, screen]) =>
  placeOnDay(day, status, others, TZ, now);
assert.equal(place("2026-08-10", "INTERVIEW"), null); // tomorrow, for this user
assert.equal(isoDateKeyInTimezone(place("2026-08-09", "INTERVIEW")!, TZ), "2026-08-09");
assert.equal(isoDateKeyInTimezone(place("2026-08-03", "OA")!, TZ), "2026-08-03");
// On a day that already has steps: after them, except Applied, which goes first.
assert.ok(place("2026-08-05", "INTERVIEW")! > screen.occurredAt);
assert.ok(place("2026-08-05", "APPLIED")! < screen.occurredAt);

// --- days off and the streak ------------------------------------------------
const off = new Set(
  dayOffKeys([{ startDate: new Date("2026-08-03"), endDate: new Date("2026-08-05") }]),
);
assert.deepEqual([...off], ["2026-08-03", "2026-08-04", "2026-08-05"]);
const days = new Set(["2026-08-01", "2026-08-02", "2026-08-06", "2026-08-07"]);
assert.equal(computeCurrentStreak(days, "2026-08-07"), 2);
assert.equal(computeCurrentStreak(days, "2026-08-07", off), 4);
assert.equal(computeLongestStreak(days), 2);
assert.equal(computeLongestStreak(days, off), 4);
// In the middle of the break the streak is still standing.
assert.equal(computeCurrentStreak(new Set(["2026-08-01", "2026-08-02"]), "2026-08-05", off), 2);
// Applying on a day off counts.
assert.equal(
  computeCurrentStreak(new Set(["2026-08-01", "2026-08-02", "2026-08-04"]), "2026-08-05", off),
  3,
);
// A gap that was not planned still ends it, and a break alone is no streak.
assert.equal(computeCurrentStreak(new Set(["2026-08-01"]), "2026-08-05", off), 0);
assert.equal(computeCurrentStreak(new Set(), "2026-08-05", off), 0);

console.log("status history and days off tests passed");

import assert from "node:assert/strict";
import type { ApplicationStatus } from "@prisma/client";
import {
  buildFunnel,
  buildProductivity,
  buildStageTimes,
  statusBreakdown,
  topCompanies,
  type AnalyticsApplication,
} from "@/lib/analytics";

/**
 * Covers the pure aggregation that backs the MCP `get_search_summary` tool
 * (via `getSearchSummaryForUser` in lib/applications/service.ts). DB-bound
 * service functions are exercised end-to-end with the MCP Inspector instead.
 */

let idCounter = 0;
function app(
  status: ApplicationStatus,
  opts: {
    company?: string;
    date?: string;
    responseReceived?: boolean;
    events?: ApplicationStatus[];
  } = {},
): AnalyticsApplication {
  const id = `app-${idCounter++}`;
  const applicationDate = new Date(opts.date ?? "2026-07-01");
  const eventStatuses = opts.events ?? [status];
  return {
    id,
    company: opts.company ?? "Acme",
    applicationDate,
    status,
    responseReceived: opts.responseReceived ?? false,
    events: eventStatuses.map((s) => ({
      status: s,
      occurredAt: applicationDate,
    })),
  };
}

// --- statusBreakdown -------------------------------------------------------
const breakdown = statusBreakdown([
  app("APPLIED"),
  app("APPLIED"),
  app("REJECTED"),
  app("OFFER"),
]);
assert.equal(breakdown.APPLIED, 2);
assert.equal(breakdown.REJECTED, 1);
assert.equal(breakdown.OFFER, 1);
assert.equal(breakdown.GHOSTED, 0, "unused statuses are zero-filled");
assert.equal(
  Object.values(breakdown).reduce((a, b) => a + b, 0),
  4,
  "counts sum to the number of applications",
);

// --- buildFunnel -----------------------------------------------------------
const funnel = buildFunnel([
  app("APPLIED"),
  app("REJECTED", { events: ["APPLIED", "REJECTED"] }),
  app("INTERVIEW", { events: ["APPLIED", "INTERVIEW"] }),
  app("OFFER", { events: ["APPLIED", "INTERVIEW", "FINAL_ROUND", "OFFER"] }),
]);
const stage = (key: string) => funnel.find((s) => s.key === key)?.count;
assert.equal(stage("applied"), 4, "everyone is counted as applied");
assert.equal(stage("response"), 3, "rejected + interview + offer are responses");
assert.equal(stage("interview"), 2, "interview + offer reached interview");
assert.equal(stage("final"), 1, "only the offer reached a final round");
assert.equal(stage("offer"), 1);

// --- buildProductivity -----------------------------------------------------
const productivity = buildProductivity(
  [
    app("APPLIED", { date: "2026-07-01" }),
    app("APPLIED", { date: "2026-07-01" }),
    app("REJECTED", { date: "2026-07-02", events: ["APPLIED", "REJECTED"] }),
    app("INTERVIEW", { date: "2026-07-03", events: ["APPLIED", "INTERVIEW"] }),
  ],
  5,
  "UTC",
);
assert.equal(productivity.total, 4);
assert.equal(productivity.longestStreak, 5, "longest streak is passed through");
assert.equal(productivity.bestDay?.count, 2, "best day has two applications");
assert.equal(productivity.responseRate, 0.5, "2 of 4 got a response");
assert.equal(productivity.interviewRate, 0.25, "1 of 4 reached interview");

// Days are the user's: 6pm on Dec 31 in Los Angeles is already January in UTC.
const evening = buildProductivity(
  [app("APPLIED", { date: "2027-01-01T02:00:00Z" })],
  1,
  "America/Los_Angeles",
);
assert.equal(evening.bestDay?.date, "2026-12-31");
assert.equal(evening.mostActiveMonth?.key, "2026-12");

// --- buildStageTimes -------------------------------------------------------
const history = (...steps: [ApplicationStatus, number][]) => ({
  events: steps.map(([status, day]) => ({
    status,
    occurredAt: new Date(Date.parse("2026-07-01T12:00:00Z") + day * 86_400_000),
  })),
});
assert.deepEqual(
  buildStageTimes([
    history(["APPLIED", 0], ["INTERVIEW", 4], ["REJECTED", 10]),
    history(["APPLIED", 0], ["REJECTED", 150]),
    history(["REJECTED", 8], ["APPLIED", 0]), // order in the array does not matter
    history(["APPLIED", 0]), // still waiting
    history(["APPLIED", 0], ["GHOSTED", 90]), // gave up, not answered
    history(["INTERVIEW", 0], ["OFFER", 0.001], ["REJECTED", 3]), // mis-click
  ]),
  [
    { status: "APPLIED", medianDays: 8, count: 3 },
    { status: "INTERVIEW", medianDays: 6, count: 1 },
  ],
);
assert.deepEqual(buildStageTimes([]), []);

// empty input must not throw
const empty = buildProductivity([], 0, "UTC");
assert.equal(empty.total, 0);
assert.equal(empty.responseRate, 0);
assert.equal(empty.bestDay, null);

// --- topCompanies ----------------------------------------------------------
const companies = topCompanies([
  app("APPLIED", { company: "Acme" }),
  app("INTERVIEW", { company: "Acme" }),
  app("APPLIED", { company: "Globex" }),
]);
assert.equal(companies[0]?.company, "Acme", "most-applied company sorts first");
assert.equal(companies[0]?.total, 2);
assert.equal(companies[0]?.positive, 1, "interview counts as positive");

console.log("analytics summary tests passed");

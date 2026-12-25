import assert from "node:assert/strict";
import type { ApplicationStatus } from "@prisma/client";
import {
  createApplicationMatcher,
  findImportDuplicates,
  roleKey,
  type JobCandidate,
  type KnownApplication,
} from "./duplicates";

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

function known(
  applied: string,
  status: ApplicationStatus,
  over: Partial<KnownApplication> = {},
): KnownApplication {
  return {
    id: applied,
    company: "Acme",
    role: "Software Engineer",
    location: null,
    jobLink: null,
    status,
    applicationDate: day(applied),
    ...over,
  };
}
const kinds = (apps: KnownApplication[], on: string, over: Partial<JobCandidate> = {}) =>
  createApplicationMatcher(apps)({
    company: "Acme",
    role: "Software Engineer",
    applicationDate: day(on),
    ...over,
  }).map((m) => m.kind);

// Applied in March, rejected, reopened in August: a new application.
assert.deepEqual(kinds([known("2026-03-10", "REJECTED")], "2026-08-05"), ["earlier"]);
// The same even when nobody ever answered in March.
assert.deepEqual(kinds([known("2026-03-10", "APPLIED")], "2026-08-05"), ["earlier"]);
// Still waiting on one from three weeks ago: probably the same one.
assert.deepEqual(kinds([known("2026-07-15", "APPLIED")], "2026-08-05"), ["duplicate"]);
// Rejected three weeks ago, then a new posting: new.
assert.deepEqual(kinds([known("2026-07-15", "REJECTED")], "2026-08-05"), ["earlier"]);
// Within a week it is one application whatever its status.
assert.deepEqual(kinds([known("2026-08-01", "REJECTED")], "2026-08-05"), ["duplicate"]);

const posting = (id: string) => `https://boards.greenhouse.io/acme/jobs/${id}`;
// Two ids on one job board are two openings, however alike the titles.
assert.deepEqual(
  kinds([known("2026-08-04", "APPLIED", { jobLink: posting("4000001") })], "2026-08-05", {
    jobLink: posting("4000002"),
  }),
  ["earlier"],
);
// The same posting is found by its link alone, before the page has been read.
assert.deepEqual(
  kinds([known("2026-05-01", "INTERVIEW", { jobLink: posting("4000001") })], "2026-08-05", {
    company: null,
    role: null,
    jobLink: `${posting("4000001")}?utm_source=x`,
  }),
  ["duplicate"],
);
// Different company or role: nothing.
assert.deepEqual(kinds([known("2026-08-04", "APPLIED")], "2026-08-05", { company: "Beta" }), []);
assert.deepEqual(kinds([known("2026-08-04", "APPLIED")], "2026-08-05", { role: "Designer" }), []);
// Duplicates come before earlier applications.
assert.deepEqual(
  kinds([known("2026-03-01", "REJECTED"), known("2026-08-03", "APPLIED")], "2026-08-05"),
  ["duplicate", "earlier"],
);
// Names that collide with object prototypes are ordinary names.
assert.deepEqual(
  kinds([known("2026-08-04", "APPLIED", { company: "constructor" })], "2026-08-05", {
    company: "constructor",
  }),
  ["duplicate"],
);

assert.equal(roleKey("Sr. Software Engineer (Remote, US)"), roleKey("Senior Software Engineer"));
assert.notEqual(roleKey("Software Engineer I"), roleKey("Software Engineer II"));

// --- import -----------------------------------------------------------------
const row = (on: string, over: Partial<JobCandidate> = {}) => ({
  applicationDate: day(on),
  ...over,
  company: over.company ?? "Acme",
  role: over.role ?? "Software Engineer",
});
const sheet = [row("2026-03-10"), row("2026-08-05"), row("2026-08-05", { company: "Beta" })];
assert.deepEqual([...findImportDuplicates(sheet, [])], []);
// Importing the same sheet again leaves every row out.
assert.deepEqual(
  [
    ...findImportDuplicates(sheet, [
      known("2026-03-10", "REJECTED"),
      known("2026-08-05", "APPLIED"),
      known("2026-08-05", "APPLIED", { id: "b", company: "Beta" }),
    ]),
  ],
  [0, 1, 2],
);
// A repeat inside the sheet is left out; the same role in another city is not.
assert.deepEqual([...findImportDuplicates([row("2026-08-05"), row("2026-08-05")], [])], [1]);
assert.deepEqual(
  [
    ...findImportDuplicates(
      [row("2026-08-05", { location: "Austin" })],
      [known("2026-08-05", "APPLIED", { location: "Boston" })],
    ),
  ],
  [],
);

console.log("duplicate matching tests passed");

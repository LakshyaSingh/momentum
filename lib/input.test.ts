import assert from "node:assert/strict";
import { applicationInputToRowPatch } from "@/lib/application-row-form";
import { csvCell, stripFormulaGuard } from "@/lib/csv";
import { dateFromInputValue, isoDateKey, isoDateKeyInTimezone, parseDateInTimezone } from "@/lib/utils";
import { ApplicationEditSchema, ApplicationSchema, ApplicationUpdateSchema } from "@/lib/validators";

// --- clearing a field -------------------------------------------------------
const cleared = ApplicationEditSchema.parse({ notes: "", salary: "  ", jobLink: "", location: "Austin" });
assert.equal(cleared.notes, null);
assert.equal(cleared.salary, null);
assert.equal(cleared.jobLink, null);
assert.equal(cleared.location, "Austin");
// A field that was not sent is left alone, and the status is not reset.
assert.ok(!("recruiter" in cleared));
assert.equal(ApplicationUpdateSchema.parse({ id: "1", notes: "x" }).status, undefined);
// The list row shows the cleared value at once.
assert.deepEqual(applicationInputToRowPatch(cleared), {
  location: "Austin",
  jobLink: null,
  salary: null,
  notes: null,
});
// On create an empty field is just absent.
assert.equal(
  ApplicationSchema.parse({ company: "A", role: "B", applicationDate: new Date(), notes: "" }).notes,
  undefined,
);

// --- CSV --------------------------------------------------------------------
assert.equal(csvCell('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
assert.equal(csvCell("- applied by email"), "- applied by email");
assert.equal(csvCell("Acme, Inc."), '"Acme, Inc."');
for (const value of ["=1+1", "+44 20", "@x", "-cmd", "plain", "'quoted'"]) {
  assert.equal(stripFormulaGuard(csvCell(value)), value);
}

// --- dates ------------------------------------------------------------------
// Picking a day saves that day wherever the browser is.
assert.equal(isoDateKey(dateFromInputValue("2026-12-20")), "2026-12-20");
for (const zone of ["America/Los_Angeles", "Asia/Kolkata", "Pacific/Kiritimati", "UTC"]) {
  assert.equal(isoDateKeyInTimezone(parseDateInTimezone("2026-12-20", zone), zone), "2026-12-20");
}

console.log("input handling tests passed");

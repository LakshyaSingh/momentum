/**
 * Spreadsheets run a cell that starts with one of these as a formula, so text
 * from a job posting could do that on opening the export. A leading apostrophe
 * tells them it is text. "-" is only guarded when it does not start a number or
 * a plain "- note".
 */
const FORMULA_START = /^(?:[=+@\t\r]|-(?![\d\s.]))/;

export function csvCell(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Undo the guard when one of our own exports is imported again. */
export function stripFormulaGuard(value: string): string {
  return value.startsWith("'") && FORMULA_START.test(value.slice(1)) ? value.slice(1) : value;
}

import type { CheerioAPI } from "cheerio";
import { jobPostings } from "@/lib/job-link/description";

/** What a posting's own page or API says about it. */
export type Listing = "open" | "closed";

const CLOSED_PHRASES = [
  "no longer accepting applications",
  "this position is no longer available",
  "this job is no longer available",
  "this role is no longer available",
  "the job you are looking for is no longer",
  "the job you are trying to apply for has been filled",
  "this position has been filled",
  "this job has been filled",
  "this posting has been closed",
  "this posting is no longer available",
  "this job posting is no longer",
  "job posting has expired",
  "this job has expired",
  "this requisition is closed",
];

/** Time zones and "until end of day" make the exact moment unreliable. */
const GRACE_MS = 86_400_000;

/**
 * Whether a page says its posting has closed. `visibleText` must be text a
 * person would see: many sites ship every message they might ever show,
 * including "no longer accepting applications", inside a script.
 */
export function pageSaysClosed($: CheerioAPI, visibleText: string, now = Date.now()): boolean {
  const text = visibleText.toLowerCase();
  if (CLOSED_PHRASES.some((phrase) => text.includes(phrase))) return true;

  const postings = jobPostings($);
  if (postings.length !== 1) return false;
  const until = postings[0]!.validThrough;
  const expires = typeof until === "string" ? Date.parse(until) : Number.NaN;
  return !Number.isNaN(expires) && expires + GRACE_MS < now;
}

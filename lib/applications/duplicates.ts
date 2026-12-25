import type { ApplicationStatus } from "@prisma/client";
import { normalizeCompanyNameForMatch } from "@/lib/company-lookup";
import { jobKeyFromUrl, type JobKey } from "@/lib/job-link/job-key";

/**
 * Is this job already in the tracker?
 *
 * The hard case is a role that closes and opens again: applied in March,
 * rejected, posted again in August under the same title. That is a second real
 * application and must be logged as one, so a match is one of two things:
 *
 *   duplicate — almost certainly the same application, about to be logged twice
 *   earlier   — the same role, applied to before; worth knowing, still new
 *
 * Nothing here blocks anything. The web app shows a note, and the MCP server
 * asks before creating a duplicate.
 */

/** Two entries this close together are one application, whatever its status. */
const SAME_APPLICATION_DAYS = 7;
/** The same posting this soon after an answer is still the same application. */
const SAME_POSTING_DAYS = 30;
/** An unanswered application this old no longer explains a fresh posting. */
const OPEN_ROLE_DAYS = 60;

const DAY_MS = 86_400_000;

const OPEN_STATUSES = new Set<ApplicationStatus>([
  "APPLIED",
  "OA",
  "RECRUITER_SCREEN",
  "INTERVIEW",
  "FINAL_ROUND",
]);

export type KnownApplication = {
  id: string;
  company: string;
  role: string;
  location: string | null;
  jobLink: string | null;
  status: ApplicationStatus;
  applicationDate: Date;
};

export type JobCandidate = {
  company?: string | null;
  role?: string | null;
  location?: string | null;
  jobLink?: string | null;
  /** When the candidate was applied to; now for a job not applied to yet. */
  applicationDate: Date;
};

export type ApplicationMatch = {
  kind: "duplicate" | "earlier";
  samePosting: boolean;
  /** Days between the two applications. */
  gapDays: number;
  application: KnownApplication;
};

const ROLE_WORDS = new Map([
  ["sr", "senior"],
  ["jr", "junior"],
  ["eng", "engineer"],
  ["engr", "engineer"],
  ["mgr", "manager"],
  ["dev", "developer"],
  ["swe", "software engineer"],
  ["sde", "software engineer"],
  ["fullstack", "full stack"],
  ["frontend", "front end"],
  ["backend", "back end"],
  ["i", "1"],
  ["ii", "2"],
  ["iii", "3"],
  ["iv", "4"],
]);

/** Where and how, not what: "Engineer (Remote, US)" is the same role as "Engineer". */
const ROLE_NOISE = new Set(["remote", "hybrid", "onsite", "us", "usa", "the", "and"]);

const plain = (value: string) => value.trim().toLowerCase();

function companyKey(value: string | null | undefined): string {
  if (!value) return "";
  // A name with no Latin letters normalises to nothing; compare it as written.
  return normalizeCompanyNameForMatch(value) || plain(value);
}

export function roleKey(value: string | null | undefined): string {
  if (!value) return "";
  const words = value
    .toLowerCase()
    .replace(/\(\s*[mfdwx](\s*\/\s*[mfdwx])+\s*\)/g, " ") // (m/f/d)
    .replace(/on[- ]site/g, "onsite")
    .replace(/[^a-z0-9+#]+/g, " ")
    .split(" ")
    .filter((word) => word && !ROLE_NOISE.has(word))
    .map((word) => ROLE_WORDS.get(word) ?? word);
  return words.join(" ") || plain(value);
}

/** Two ids from one platform that differ are two postings, however alike the titles. */
const differentPosting = (a: JobKey | null, b: JobKey | null) =>
  Boolean(a?.platform && a.platform === b?.platform && a.key !== b.key);

/**
 * Index the user's applications once, then match any number of candidates.
 * An import checks thousands of rows against thousands of applications.
 */
export function createApplicationMatcher(known: KnownApplication[]) {
  const byRole = new Map<string, KnownApplication[]>();
  const byPosting = new Map<string, KnownApplication[]>();
  const jobKeys = new Map<string, JobKey | null>();
  const add = (map: Map<string, KnownApplication[]>, key: string, app: KnownApplication) => {
    const list = map.get(key);
    if (list) list.push(app);
    else map.set(key, [app]);
  };
  const roleIndexKey = (company: string, role: string) => `${company}\n${role}`;

  for (const app of known) {
    const jobKey = jobKeyFromUrl(app.jobLink);
    jobKeys.set(app.id, jobKey);
    add(byRole, roleIndexKey(companyKey(app.company), roleKey(app.role)), app);
    // Without a platform id a link may be a careers page shared by many roles,
    // so on its own it proves nothing.
    if (jobKey?.platform) add(byPosting, jobKey.key, app);
  }

  /** Best match first: duplicates, then the most recent earlier application. */
  return function match(candidate: JobCandidate): ApplicationMatch[] {
    const jobKey = jobKeyFromUrl(candidate.jobLink);
    const company = companyKey(candidate.company);
    const role = roleKey(candidate.role);

    const found = new Map<string, KnownApplication>();
    if (jobKey?.platform) {
      for (const app of byPosting.get(jobKey.key) ?? []) found.set(app.id, app);
    }
    if (company && role) {
      for (const app of byRole.get(roleIndexKey(company, role)) ?? []) found.set(app.id, app);
    }

    return [...found.values()]
      .map((application): ApplicationMatch => {
        const knownKey = jobKeys.get(application.id) ?? null;
        const samePosting = Boolean(jobKey && jobKey.key === knownKey?.key);
        const gapDays =
          Math.abs(candidate.applicationDate.getTime() - application.applicationDate.getTime()) /
          DAY_MS;
        const open = OPEN_STATUSES.has(application.status);

        const duplicate = differentPosting(jobKey, knownKey)
          ? false
          : samePosting
            ? open || gapDays <= SAME_POSTING_DAYS
            : gapDays <= SAME_APPLICATION_DAYS || (open && gapDays <= OPEN_ROLE_DAYS);

        return { kind: duplicate ? "duplicate" : "earlier", samePosting, gapDays, application };
      })
      .sort(
        (a, b) =>
          Number(b.kind === "duplicate") - Number(a.kind === "duplicate") ||
          Number(b.samePosting) - Number(a.samePosting) ||
          b.application.applicationDate.getTime() - a.application.applicationDate.getTime(),
      );
  };
}

/** What a client component needs to show a note about a match. */
export type MatchSummary = {
  id: string;
  kind: ApplicationMatch["kind"];
  company: string;
  role: string;
  status: ApplicationStatus;
  applicationDate: string;
};

export function toMatchSummary({ kind, application }: ApplicationMatch): MatchSummary {
  return {
    id: application.id,
    kind,
    company: application.company,
    role: application.role,
    status: application.status,
    applicationDate: application.applicationDate.toISOString(),
  };
}

export type ImportCandidate = JobCandidate & { company: string; role: string };

/**
 * Which rows of a spreadsheet are already in the tracker, or repeat an earlier
 * row of the same sheet. Returns the indexes to leave out.
 *
 * Stricter than `match`: these rows say when they were applied to, so the same
 * role on another day is another application. One day of slack covers dates
 * saved in a different timezone.
 */
export function findImportDuplicates(
  rows: ImportCandidate[],
  known: KnownApplication[],
): Set<number> {
  const match = createApplicationMatcher(known);
  const seen = new Set<string>();
  const duplicates = new Set<number>();

  rows.forEach((row, index) => {
    const jobKey = jobKeyFromUrl(row.jobLink);
    const identity = [
      companyKey(row.company),
      roleKey(row.role),
      plain(row.location ?? ""),
      jobKey?.key ?? plain(row.jobLink ?? ""),
      Math.floor(row.applicationDate.getTime() / DAY_MS),
    ].join("\n");

    const inTracker = match(row).some(({ kind, gapDays, application }) => {
      const otherPlace =
        row.location &&
        application.location &&
        plain(row.location) !== plain(application.location);
      return kind === "duplicate" && gapDays <= 1.05 && !otherPlace;
    });

    if (inTracker || seen.has(identity)) duplicates.add(index);
    seen.add(identity);
  });
  return duplicates;
}

import type { ApplicationStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ApplicationSchema,
  ApplicationUpdateSchema,
  type ApplicationInput,
  type ApplicationUpdate,
} from "@/lib/validators";
import { computeStreaksUncached, milestoneFor } from "@/lib/streak";
import { revalidateAllApplicationSurfaces } from "@/lib/revalidate-applications";
import { isoDateKeyInTimezone } from "@/lib/utils";
import { pickMotivationSeed } from "@/lib/motivation-seed";
import { responseReceivedForStatus } from "@/lib/response-received";
import { resolvePersistedCompanyDomain } from "@/lib/company-lookup";
import {
  applicationsOrderBy,
  buildApplicationsWhere,
  clampApplicationsPage,
  toApplicationRow,
  type ApplicationsQuery,
} from "@/lib/applications-list";
import type { ApplicationRow } from "@/components/applications/data-table";
import {
  createApplicationMatcher,
  type ApplicationMatch,
  type JobCandidate,
} from "@/lib/applications/duplicates";
import {
  latestEvent,
  nowAfter,
  placeOnDay,
  type HistoryEvent,
} from "@/lib/applications/status-history";
import { safeTimezone } from "@/lib/application-stats";
import {
  ANALYTICS_SELECT,
  buildFunnel,
  buildProductivity,
  buildStageTimes,
  statusBreakdown,
  topCompanies,
  type FunnelStage,
  type ProductivityStats,
  type StageTime,
} from "@/lib/analytics";

/**
 * Shared, `userId`-parameterized application logic. The web Server Actions
 * (`app/actions/applications.ts`) and the MCP resource server
 * (`app/api/mcp/route.ts`) both call these — the actions after a
 * cookie-session `requireUser()`, the MCP route after bearer-token validation.
 * Keeping the logic here means validation and cache invalidation stay identical
 * across both entry points.
 */

export type CreateApplicationResult =
  | {
      ok: true;
      id: string;
      motivation: { quoteId: number };
      milestone: number | null;
      currentStreak: number;
    }
  | { ok: false; error: string };

export type MutationResult = { ok: true } | { ok: false; error: string };

const revalidateAll = revalidateAllApplicationSurfaces;

const companyDomainFor = resolvePersistedCompanyDomain;

function errorMessage(err: unknown) {
  if (err instanceof Error) return err.message;
  return "Something went wrong";
}

export async function createApplicationForUser(
  userId: string,
  timezone: string,
  input: ApplicationInput,
): Promise<CreateApplicationResult> {
  try {
    const data = ApplicationSchema.parse(input);

    // Independent reads — the domain lookup can go to the network, so it must
    // not queue behind the streak query.
    const [before, companyDomain] = await Promise.all([
      computeStreaksUncached(userId, timezone),
      companyDomainFor(data),
    ]);

    const created = await prisma.application.create({
      data: {
        userId,
        company: data.company,
        companyDomain,
        role: data.role,
        location: data.location,
        jobLink: data.jobLink,
        applicationDate: data.applicationDate,
        status: data.status,
        salary: data.salary,
        recruiter: data.recruiter,
        referral: data.referral,
        notes: data.notes,
        followUpDate: data.followUpDate ?? null,
        responseReceived: responseReceivedForStatus(data.status),
        interviewStage: data.interviewStage,
        offerStatus: data.offerStatus,
        jobDescription: data.jobDescription,
        events: {
          create: { status: data.status, occurredAt: data.applicationDate },
        },
      },
    });

    const after = await computeStreaksUncached(userId, timezone);
    revalidateAll(userId);

    const reachedMilestone =
      after.current > before.current ? milestoneFor(after.current) : null;

    return {
      ok: true,
      id: created.id,
      motivation: pickMotivationSeed(),
      milestone: reachedMilestone,
      currentStreak: after.current,
    };
  } catch (err) {
    console.error("createApplicationForUser failed", err);
    return { ok: false, error: errorMessage(err) };
  }
}

const FUTURE_DATE = "That date hasn’t happened yet.";

export async function updateApplicationForUser(
  userId: string,
  timezone: string,
  input: ApplicationUpdate,
): Promise<MutationResult> {
  try {
    const data = ApplicationUpdateSchema.parse(input);

    const existing = await prisma.application.findFirst({
      where: { id: data.id, userId },
      include: { events: true },
    });
    if (!existing) return { ok: false, error: "Not found" };

    const statusChanged = data.status && data.status !== existing.status;
    const nextStatus = data.status ?? existing.status;

    let changedAt = nowAfter(existing.events);
    if (statusChanged && data.statusDate) {
      const placed = placeOnDay(
        data.statusDate,
        nextStatus,
        existing.events,
        safeTimezone(timezone),
      );
      if (!placed) return { ok: false, error: FUTURE_DATE };
      // The user picked this as the status the application is in now, so it has
      // to come last. Filling in an older step is what the timeline is for.
      changedAt = nowAfter(existing.events, placed);
    }

    // A domain is only worked out again when what it depends on changed.
    // Otherwise editing a note would undo a domain the user had cleared.
    const domainChanged =
      data.companyDomain !== undefined || data.company !== undefined || data.jobLink !== undefined;

    // The first event is the application itself, so it moves with the date.
    const appliedEvent = data.applicationDate
      ? existing.events.find(
          (event) => event.occurredAt.getTime() === existing.applicationDate.getTime(),
        )
      : undefined;

    await prisma.application.update({
      where: { id: data.id },
      data: {
        company: data.company,
        companyDomain: domainChanged
          ? await companyDomainFor({
              company: data.company ?? existing.company,
              companyDomain: data.companyDomain,
              jobLink: (data.jobLink === undefined ? existing.jobLink : data.jobLink) ?? undefined,
            })
          : undefined,
        role: data.role,
        location: data.location,
        jobLink: data.jobLink,
        applicationDate: data.applicationDate,
        status: data.status,
        salary: data.salary,
        recruiter: data.recruiter,
        referral: data.referral,
        notes: data.notes,
        followUpDate: data.followUpDate,
        responseReceived: responseReceivedForStatus(nextStatus),
        interviewStage: data.interviewStage,
        offerStatus: data.offerStatus,
        jobDescription: data.jobDescription,
        events: {
          ...(statusChanged && { create: { status: nextStatus, occurredAt: changedAt } }),
          ...(appliedEvent && {
            update: { where: { id: appliedEvent.id }, data: { occurredAt: data.applicationDate } },
          }),
        },
      },
    });

    revalidateAll(userId);
    return { ok: true };
  } catch (err) {
    console.error("updateApplicationForUser failed", err);
    return { ok: false, error: errorMessage(err) };
  }
}

export async function deleteApplicationForUser(
  userId: string,
  id: string,
): Promise<MutationResult> {
  await prisma.application.deleteMany({ where: { id, userId } });
  revalidateAll(userId);
  return { ok: true };
}

/** Move an application to a status now. */
export async function transitionStatusForUser(
  userId: string,
  id: string,
  status: ApplicationStatus,
): Promise<MutationResult> {
  const existing = await prisma.application.findFirst({
    where: { id, userId },
    include: { events: true },
  });
  if (!existing) return { ok: false, error: "Not found" };
  if (existing.status === status) return { ok: true };

  await prisma.application.update({
    where: { id },
    data: {
      status,
      events: { create: { status, occurredAt: nowAfter(existing.events) } },
      responseReceived: responseReceivedForStatus(status),
    },
  });
  revalidateAll(userId);
  return { ok: true };
}

export type HistoryResult =
  | { ok: true; status: ApplicationStatus }
  | { ok: false; error: string };

/**
 * Edit an application's history. The status the application is in follows from
 * its latest event, so an older step can be filled in, or a wrong one removed,
 * without the current status going out of step.
 */
async function editHistory(
  userId: string,
  applicationId: string,
  timezone: string,
  edit: (events: HistoryEvent[], timeZone: string) =>
    | { events: HistoryEvent[]; write: Prisma.StatusEventUpdateManyWithoutApplicationNestedInput; applicationDate?: Date }
    | string,
): Promise<HistoryResult> {
  const existing = await prisma.application.findFirst({
    where: { id: applicationId, userId },
    select: { events: true },
  });
  if (!existing) return { ok: false, error: "Not found" };

  const edited = edit(existing.events, safeTimezone(timezone));
  if (typeof edited === "string") return { ok: false, error: edited };

  const status = latestEvent(edited.events)!.status;
  await prisma.application.update({
    where: { id: applicationId },
    data: {
      status,
      responseReceived: responseReceivedForStatus(status),
      applicationDate: edited.applicationDate,
      events: edited.write,
    },
  });
  revalidateAll(userId);
  return { ok: true, status };
}

/** Add a step on a given day (YYYY-MM-DD), which may be before the latest one. */
export function addStatusEventForUser(
  userId: string,
  timezone: string,
  input: { applicationId: string; status: ApplicationStatus; day: string; note?: string },
): Promise<HistoryResult> {
  return editHistory(userId, input.applicationId, timezone, (events, timeZone) => {
    const occurredAt = placeOnDay(input.day, input.status, events, timeZone);
    if (!occurredAt) return FUTURE_DATE;
    if (
      events.some(
        (event) =>
          event.status === input.status &&
          isoDateKeyInTimezone(event.occurredAt, timeZone) === input.day,
      )
    ) {
      return "That step is already in the timeline on that day.";
    }
    const note = input.note?.trim() || null;
    return {
      events: [...events, { id: "", status: input.status, occurredAt }],
      write: { create: { status: input.status, occurredAt, note } },
    };
  });
}

/** Move a step to another day. */
export async function moveStatusEventForUser(
  userId: string,
  timezone: string,
  input: { applicationId: string; eventId: string; day: string },
): Promise<HistoryResult> {
  const application = await prisma.application.findFirst({
    where: { id: input.applicationId, userId },
    select: { applicationDate: true },
  });
  return editHistory(userId, input.applicationId, timezone, (events, timeZone) => {
    const event = events.find(({ id }) => id === input.eventId);
    if (!event) return "Not found";
    const others = events.filter(({ id }) => id !== event.id);
    const occurredAt = placeOnDay(input.day, event.status, others, timeZone);
    if (!occurredAt) return FUTURE_DATE;
    // "Applied" in the timeline and the date applied are the same fact.
    const isApplication =
      event.status === "APPLIED" &&
      event.occurredAt.getTime() === application?.applicationDate.getTime();
    return {
      events: [...others, { ...event, occurredAt }],
      write: { update: { where: { id: event.id }, data: { occurredAt } } },
      applicationDate: isApplication ? occurredAt : undefined,
    };
  });
}

export function deleteStatusEventForUser(
  userId: string,
  timezone: string,
  input: { applicationId: string; eventId: string },
): Promise<HistoryResult> {
  return editHistory(userId, input.applicationId, timezone, (events) => {
    if (!events.some(({ id }) => id === input.eventId)) return "Not found";
    if (events.length === 1) return "An application needs at least one status.";
    return {
      events: events.filter(({ id }) => id !== input.eventId),
      write: { delete: { id: input.eventId } },
    };
  });
}

/** The few columns matching needs, for every application the user has. */
export function knownApplicationsForUser(userId: string) {
  return prisma.application.findMany({
    where: { userId },
    select: {
      id: true,
      company: true,
      role: true,
      location: true,
      jobLink: true,
      status: true,
      applicationDate: true,
    },
  });
}

/** For each candidate, the applications that look like the same job. */
export async function findMatchesForUser(
  userId: string,
  candidates: JobCandidate[],
): Promise<ApplicationMatch[][]> {
  if (candidates.length === 0) return [];
  return candidates.map(createApplicationMatcher(await knownApplicationsForUser(userId)));
}

/**
 * Read the posting and keep its description, for an application logged without
 * one: through Claude, or submitted before the page had been read. Meant to run
 * after the response has been sent. Best effort, because many sites cannot be
 * read, and it never replaces a description that is already there.
 */
export async function saveMissingDescription(applicationId: string, jobLink: string) {
  try {
    const { parseJobLink } = await import("@/lib/job-link/extract-fields");
    const result = await parseJobLink(jobLink);
    if (!result.ok || !result.fields.description) return;
    await prisma.application.updateMany({
      where: { id: applicationId, jobDescription: null },
      data: { jobDescription: result.fields.description },
    });
  } catch (err) {
    console.error("saveMissingDescription failed", err);
  }
}

export type ListApplicationsResult = {
  rows: ApplicationRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export async function listApplicationsForUser(
  userId: string,
  query: ApplicationsQuery,
): Promise<ListApplicationsResult> {
  const where = buildApplicationsWhere(userId, query);
  const total = await prisma.application.count({ where });
  const page = clampApplicationsPage(query.page, total, query.pageSize);
  const apps = await prisma.application.findMany({
    where,
    orderBy: applicationsOrderBy(query),
    skip: (page - 1) * query.pageSize,
    take: query.pageSize,
  });
  return {
    rows: apps.map(toApplicationRow),
    total,
    page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export type ApplicationDetail = ApplicationRow & {
  jobDescription: string | null;
  timeline: { status: ApplicationStatus; occurredAt: string; note: string | null }[];
};

export async function getApplicationForUser(
  userId: string,
  id: string,
): Promise<ApplicationDetail | null> {
  const app = await prisma.application.findFirst({
    where: { id, userId },
    include: { events: { orderBy: { occurredAt: "asc" } } },
    omit: { jobDescription: false },
  });
  if (!app) return null;
  return {
    ...toApplicationRow(app),
    jobDescription: app.jobDescription,
    timeline: app.events.map((e) => ({
      status: e.status,
      occurredAt: e.occurredAt.toISOString(),
      note: e.note,
    })),
  };
}

export type SearchSummary = {
  total: number;
  streak: { current: number; longest: number; appliedToday: number };
  statusBreakdown: Record<ApplicationStatus, number>;
  funnel: FunnelStage[];
  productivity: ProductivityStats;
  stageTimes: StageTime[];
  topCompanies: ReturnType<typeof topCompanies>;
};

/**
 * One-shot snapshot for natural-language querying by a connecting agent:
 * funnel, productivity, streak, per-status counts, and top companies.
 */
export async function getSearchSummaryForUser(
  userId: string,
  timezone: string,
): Promise<SearchSummary> {
  const applications = await prisma.application.findMany({
    where: { userId },
    select: ANALYTICS_SELECT,
    orderBy: { applicationDate: "desc" },
  });

  const streaks = await computeStreaksUncached(userId, timezone);

  return {
    total: applications.length,
    streak: {
      current: streaks.current,
      longest: streaks.longest,
      appliedToday: streaks.appliedToday,
    },
    statusBreakdown: statusBreakdown(applications),
    funnel: buildFunnel(applications),
    productivity: buildProductivity(applications, streaks.longest, safeTimezone(timezone)),
    stageTimes: buildStageTimes(applications),
    topCompanies: topCompanies(applications),
  };
}

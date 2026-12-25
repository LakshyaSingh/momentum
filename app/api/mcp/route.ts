import { createMcpHandler, withMcpAuth } from "mcp-handler";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { after } from "next/server";
import { z } from "zod";
import { ApplicationStatus } from "@prisma/client";
import { verifyAccessToken } from "@/lib/supabase/verify-token";
import { toMatchSummary, type ApplicationMatch } from "@/lib/applications/duplicates";
import {
  addStatusEventForUser,
  createApplicationForUser,
  deleteApplicationForUser,
  findMatchesForUser,
  getApplicationForUser,
  getSearchSummaryForUser,
  listApplicationsForUser,
  saveMissingDescription,
  transitionStatusForUser,
  updateApplicationForUser,
} from "@/lib/applications/service";
import {
  APPLICATIONS_PAGE_SIZE,
  type ApplicationsQuery,
} from "@/lib/applications-list";
import { parseJobLink } from "@/lib/job-link/extract-fields";
import { DATE_KEY, isoDateKeyInTimezone, parseDateInTimezone } from "@/lib/utils";
import { assertSafeJobUrl } from "@/lib/job-link/is-safe-url";

export const runtime = "nodejs";
export const maxDuration = 60;

const STATUS_VALUES = Object.values(ApplicationStatus) as [
  ApplicationStatus,
  ...ApplicationStatus[],
];

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

const json = (data: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});
const fail = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

/** A match with its date as the user's calendar day, ready to say out loud. */
function describeMatch(match: ApplicationMatch, timezone: string) {
  const { kind: _kind, applicationDate: _date, ...rest } = toMatchSummary(match);
  return { ...rest, appliedOn: isoDateKeyInTimezone(match.application.applicationDate, timezone) };
}

/** Stages in order. An answer (offer, rejection, …) outranks every stage. */
const STATUS_RANK: Record<ApplicationStatus, number> = {
  APPLIED: 0,
  OA: 1,
  RECRUITER_SCREEN: 2,
  INTERVIEW: 3,
  FINAL_ROUND: 4,
  OFFER: 5,
  REJECTED: 5,
  GHOSTED: 5,
  WITHDRAWN: 5,
};

/** Pull the token-scoped user out of the request auth info. */
function authedUser(ctx: { http?: { authInfo?: AuthInfo } }) {
  const info = ctx.http?.authInfo?.extra as
    | { userId?: string; timezone?: string }
    | undefined;
  if (!info?.userId) return null;
  return { userId: info.userId, timezone: info.timezone ?? "UTC" };
}

function buildQuery(input: {
  page?: number;
  pageSize?: number;
  query?: string;
  statuses?: ApplicationStatus[];
  sort?: ApplicationsQuery["sort"];
  dir?: ApplicationsQuery["dir"];
}): ApplicationsQuery {
  return {
    page: input.page && input.page > 0 ? input.page : 1,
    pageSize: Math.min(input.pageSize ?? APPLICATIONS_PAGE_SIZE, 200),
    search: input.query?.trim() ?? "",
    statuses: input.statuses ?? [],
    sort: input.sort ?? "applicationDate",
    dir: input.dir ?? "desc",
    // MCP tools operate on logged applications only; the queue is web-UI only.
    tab: "applications",
  };
}

// Tool annotations are hints for clients deciding what to confirm with the
// user. Every tool touches only the caller's own tracker, so none is open-world
// except parse_job_link, which fetches a public URL.
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "create_application",
      {
        title: "Create application",
        description:
          "Add a job application to the tracker. Use this when an email confirms a new application was submitted (e.g. a 'thanks for applying' message). applicationDate defaults to today if omitted; pass the real date when adding an older one. If the job looks like one already in the tracker, nothing is saved and the existing entry is returned: ask the user whether to update that entry or add a separate application, then call again with ifDuplicate. A role the user applied to before that has since reopened is not a duplicate: it is added as a new application, and the earlier ones are listed in previousApplications.",
        inputSchema: z.object({
          company: z.string().min(1).describe("Company name"),
          role: z.string().min(1).describe("Job title / role"),
          status: z
            .enum(STATUS_VALUES)
            .optional()
            .describe("Defaults to APPLIED"),
          applicationDate: z
            .string()
            .optional()
            .describe("ISO date or YYYY-MM-DD; defaults to today"),
          location: z.string().optional(),
          jobLink: z.string().optional().describe("URL to the job posting"),
          companyDomain: z
            .string()
            .optional()
            .describe("Company website domain, e.g. stripe.com"),
          salary: z.string().optional(),
          recruiter: z.string().optional(),
          referral: z.string().optional(),
          notes: z.string().optional(),
          interviewStage: z.string().optional(),
          offerStatus: z.string().optional(),
          followUpDate: z.string().optional().describe("ISO date"),
          ifDuplicate: z
            .enum(["ask", "update", "create"])
            .optional()
            .describe(
              "What to do when the job is already in the tracker. ask (default): save nothing and return the existing entry. update: add the details given here to the existing entry; its date is kept and its status never moves backwards. create: add a separate application anyway. Only use update or create after the user has chosen.",
            ),
        }),
        annotations: { ...WRITE, idempotentHint: false },
      },
      async (input, ctx) => {
        const auth = authedUser(ctx);
        if (!auth) return fail("Unauthorized");
        const { userId, timezone } = auth;
        const applicationDate = input.applicationDate
          ? parseDateInTimezone(input.applicationDate, timezone)
          : new Date();
        const followUpDate = input.followUpDate
          ? parseDateInTimezone(input.followUpDate, timezone)
          : undefined;
        if (Number.isNaN(applicationDate.getTime())) return fail("applicationDate is not a date");

        const [matches = []] = await findMatchesForUser(userId, [{ ...input, applicationDate }]);
        const duplicate = matches.find(({ kind }) => kind === "duplicate");
        const { ifDuplicate = "ask", ...fields } = input;

        if (duplicate && ifDuplicate === "ask") {
          return json({
            created: false,
            duplicate: true,
            existing: describeMatch(duplicate, timezone),
            next: "Nothing was saved. Ask the user whether to update this entry (ifDuplicate: \"update\") or add a separate application (ifDuplicate: \"create\").",
          });
        }

        if (duplicate && ifDuplicate === "update") {
          const { id, status: current } = duplicate.application;
          const given = fields.status;
          const status = given && STATUS_RANK[given] > STATUS_RANK[current] ? given : undefined;
          const existing = await getApplicationForUser(userId, id);
          const notes =
            fields.notes && existing?.notes && !existing.notes.includes(fields.notes)
              ? `${existing.notes}\n\n${fields.notes}`
              : fields.notes;
          const result = await updateApplicationForUser(userId, timezone, {
            id,
            // Only what was actually given: an empty value would clear a field.
            ...Object.fromEntries(
              Object.entries({
                location: fields.location,
                jobLink: fields.jobLink,
                companyDomain: fields.companyDomain,
                salary: fields.salary,
                recruiter: fields.recruiter,
                referral: fields.referral,
                interviewStage: fields.interviewStage,
                offerStatus: fields.offerStatus,
                notes,
                status,
                followUpDate,
              }).filter(([, value]) => value),
            ),
          });
          if (!result.ok) return fail(result.error);
          return json({
            created: false,
            updated: true,
            id,
            status: status ?? current,
            ...(given && given !== current && !status
              ? { note: `Status stays ${current}; ${given} would move it backwards.` }
              : {}),
          });
        }

        const result = await createApplicationForUser(userId, timezone, {
          company: fields.company,
          role: fields.role,
          status: fields.status ?? ApplicationStatus.APPLIED,
          applicationDate,
          location: fields.location,
          jobLink: fields.jobLink,
          companyDomain: fields.companyDomain,
          salary: fields.salary,
          recruiter: fields.recruiter,
          referral: fields.referral,
          notes: fields.notes,
          interviewStage: fields.interviewStage,
          offerStatus: fields.offerStatus,
          followUpDate,
        });
        if (!result.ok) return fail(result.error);

        const { id } = result;
        const { jobLink } = fields;
        if (jobLink) after(() => saveMissingDescription(id, jobLink));
        return json({
          ok: true,
          created: true,
          id,
          currentStreak: result.currentStreak,
          milestone: result.milestone,
          ...(matches.length > 0 && {
            previousApplications: matches.slice(0, 3).map((m) => describeMatch(m, timezone)),
          }),
        });
      },
    );

    server.registerTool(
      "find_applications",
      {
        title: "Find applications",
        description:
          "Search applications by free text (company, role, location, notes, recruiter) and/or status. Returns matching rows WITH their ids — use this to locate an application before updating its status.",
        inputSchema: z.object({
          query: z.string().optional().describe("Free-text search"),
          statuses: z.array(z.enum(STATUS_VALUES)).optional(),
          limit: z.number().int().min(1).max(200).optional(),
        }),
        annotations: READ_ONLY,
      },
      async (input, ctx) => {
        const auth = authedUser(ctx);
        if (!auth) return fail("Unauthorized");
        const result = await listApplicationsForUser(
          auth.userId,
          buildQuery({
            query: input.query,
            statuses: input.statuses,
            pageSize: input.limit ?? 25,
          }),
        );
        return json({ total: result.total, matches: result.rows });
      },
    );

    server.registerTool(
      "list_applications",
      {
        title: "List applications",
        description:
          "Paginated, sortable list of the user's applications with optional text/status filters.",
        inputSchema: z.object({
          page: z.number().int().min(1).optional(),
          pageSize: z.number().int().min(1).max(200).optional(),
          query: z.string().optional(),
          statuses: z.array(z.enum(STATUS_VALUES)).optional(),
          sort: z
            .enum(["applicationDate", "company", "role", "status"])
            .optional(),
          dir: z.enum(["asc", "desc"]).optional(),
        }),
        annotations: READ_ONLY,
      },
      async (input, ctx) => {
        const auth = authedUser(ctx);
        if (!auth) return fail("Unauthorized");
        const result = await listApplicationsForUser(
          auth.userId,
          buildQuery(input),
        );
        return json(result);
      },
    );

    server.registerTool(
      "get_application",
      {
        title: "Get application",
        description:
          "Fetch a single application by id, including its full status timeline and the saved job description when there is one.",
        inputSchema: z.object({ id: z.string().min(1) }),
        annotations: READ_ONLY,
      },
      async ({ id }, ctx) => {
        const auth = authedUser(ctx);
        if (!auth) return fail("Unauthorized");
        const app = await getApplicationForUser(auth.userId, id);
        if (!app) return fail("Not found");
        return json(app);
      },
    );

    server.registerTool(
      "update_application_status",
      {
        title: "Update application status",
        description:
          "Record a status change on an application (writes a timeline event). Use this when an email changes the outcome, e.g. a rejection ('we've moved forward with other candidates') sets status to REJECTED. Pass occurredOn with the date of the email when it was not today. A change dated before the latest one is added to the history without altering the current status, which is returned as currentStatus.",
        inputSchema: z.object({
          id: z.string().min(1),
          status: z.enum(STATUS_VALUES),
          occurredOn: z
            .string()
            .optional()
            .describe("The day it happened, YYYY-MM-DD or ISO date; defaults to now"),
          note: z.string().max(500).optional().describe("Shown under this step in the timeline"),
        }),
        annotations: { ...WRITE, idempotentHint: false },
      },
      async ({ id, status, occurredOn, note }, ctx) => {
        const auth = authedUser(ctx);
        if (!auth) return fail("Unauthorized");
        if (!occurredOn && !note) {
          const result = await transitionStatusForUser(auth.userId, id, status);
          return result.ok ? json({ ok: true, id, currentStatus: status }) : fail(result.error);
        }

        const date = occurredOn ? parseDateInTimezone(occurredOn, auth.timezone) : new Date();
        if (Number.isNaN(date.getTime())) return fail("occurredOn is not a date");
        const day =
          occurredOn && DATE_KEY.test(occurredOn)
            ? occurredOn
            : isoDateKeyInTimezone(date, auth.timezone);
        const result = await addStatusEventForUser(auth.userId, auth.timezone, {
          applicationId: id,
          status,
          day,
          note,
        });
        return result.ok ? json({ ok: true, id, currentStatus: result.status }) : fail(result.error);
      },
    );

    server.registerTool(
      "update_application",
      {
        title: "Update application",
        description:
          "Update one or more fields of an existing application. Only provided fields change; an empty string clears a field. Changing `status` also records a timeline event dated now (use update_application_status to give a date).",
        inputSchema: z.object({
          id: z.string().min(1),
          company: z.string().optional(),
          role: z.string().optional(),
          status: z.enum(STATUS_VALUES).optional(),
          applicationDate: z.string().optional(),
          location: z.string().optional(),
          jobLink: z.string().optional(),
          companyDomain: z.string().optional(),
          salary: z.string().optional(),
          recruiter: z.string().optional(),
          referral: z.string().optional(),
          notes: z.string().optional(),
          interviewStage: z.string().optional(),
          offerStatus: z.string().optional(),
          followUpDate: z.string().optional(),
        }),
        annotations: { ...WRITE, idempotentHint: false },
      },
      async (input, ctx) => {
        const auth = authedUser(ctx);
        if (!auth) return fail("Unauthorized");
        const { id, applicationDate, followUpDate, ...rest } = input;
        const result = await updateApplicationForUser(auth.userId, auth.timezone, {
          id,
          ...rest,
          ...(applicationDate
            ? { applicationDate: parseDateInTimezone(applicationDate, auth.timezone) }
            : {}),
          ...(followUpDate !== undefined
            ? {
                followUpDate: followUpDate
                  ? parseDateInTimezone(followUpDate, auth.timezone)
                  : null,
              }
            : {}),
        });
        if (!result.ok) return fail(result.error);
        return json({ ok: true, id });
      },
    );

    server.registerTool(
      "delete_application",
      {
        title: "Delete application",
        description: "Permanently delete an application by id.",
        inputSchema: z.object({ id: z.string().min(1) }),
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async ({ id }, ctx) => {
        const auth = authedUser(ctx);
        if (!auth) return fail("Unauthorized");
        await deleteApplicationForUser(auth.userId, id);
        return json({ ok: true, id });
      },
    );

    server.registerTool(
      "get_search_summary",
      {
        title: "Get job-search summary",
        description:
          "Return an aggregate snapshot of the user's job search: totals, current/longest streak, per-status counts, the applied→offer funnel, productivity stats (best day, avg/week, response & interview rates), typical days spent in each stage, and top companies. Use this to answer natural-language questions about how the search is going.",
        inputSchema: z.object({}),
        annotations: READ_ONLY,
      },
      async (_input, ctx) => {
        const auth = authedUser(ctx);
        if (!auth) return fail("Unauthorized");
        const summary = await getSearchSummaryForUser(
          auth.userId,
          auth.timezone,
        );
        return json(summary);
      },
    );

    server.registerTool(
      "parse_job_link",
      {
        title: "Parse job link",
        description:
          "Extract structured fields (company, role, location, salary, source) from a public job posting URL. Use before create_application to prefill details. Does not save anything.",
        inputSchema: z.object({ url: z.string().min(1).max(2048) }),
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      async ({ url }, ctx) => {
        const auth = authedUser(ctx);
        if (!auth) return fail("Unauthorized");
        try {
          assertSafeJobUrl(url);
        } catch (err) {
          return fail(err instanceof Error ? err.message : "Invalid URL");
        }
        const result = await parseJobLink(url);
        if (!result.ok) return fail(result.error);
        // The description is long and saving it needs no help from the agent:
        // create_application reads it from jobLink itself.
        const { description, ...fields } = result.fields;
        return json({
          fields,
          source: result.source,
          warning: result.warning,
          closed: result.listing === "closed",
          hasDescription: Boolean(description),
        });
      },
    );
  },
  {
    serverInfo: { name: "momentum", version: "2.1.0" },
    instructions:
      "Momentum is the user's job application tracker. Use find_applications to get an id before updating or deleting. Use get_search_summary for questions about progress, streaks or response rates. When create_application reports a duplicate, let the user decide; never pick for them.",
  },
);

const authHandler = withMcpAuth(handler, async (_req, bearerToken) => {
  if (!bearerToken) return undefined;
  const verified = await verifyAccessToken(bearerToken);
  if (!verified) return undefined;
  return {
    token: bearerToken,
    clientId: verified.clientId ?? "unknown",
    scopes: ["momentum:read", "momentum:write"],
    extra: { userId: verified.user.id, timezone: verified.user.timezone },
  } satisfies AuthInfo;
}, {
  required: true,
  // withMcpAuth builds the advertised metadata URL as `${origin}${path}`, so the
  // path must resolve against the request origin (→ /.well-known/oauth-protected-resource,
  // where that route is served). Origin is auto-detected from proxy headers.
  resourceMetadataPath: "/.well-known/oauth-protected-resource",
});

// The 2026-07-28 spec is stateless; 2025-era clients are served by the SDK's
// stateless fallback, which answers GET/DELETE session calls with 405.
export { authHandler as GET, authHandler as POST, authHandler as DELETE };

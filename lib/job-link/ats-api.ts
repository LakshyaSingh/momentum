import { descriptionToText } from "@/lib/job-link/description";
import { safeFetch } from "@/lib/job-link/safe-fetch";
import { formatSalaryDisplay } from "@/lib/job-link/salary";
import { extractSalaryFromText } from "@/lib/job-link/text-patterns";
import { cleanText, slugToLabel } from "@/lib/job-link/text-utils";
import type { ParsedJobFields } from "@/lib/job-link/types";
import { workdayCompanyFromUrl } from "@/lib/job-link/url-heuristics";

/**
 * Official, public ATS JSON endpoints.
 *
 * Greenhouse, Lever, Ashby, SmartRecruiters and Workday all serve unauthenticated
 * JSON for a published job.
 * Hitting these instead of scraping the HTML page is faster, more reliable, and
 * never trips the bot challenge that the rendered career pages serve to
 * datacenter IPs. Workday's API lives on the host in the user's URL,
 * so these calls go through `safeFetch` like any other user-supplied address.
 *
 * This stays within the project's deterministic "no headless browser, no LLM"
 * rule — it's just calling the platform's own documented data API.
 *
 * Docs:
 *   Greenhouse: https://developers.greenhouse.io/job-board.html
 *   Lever:      https://github.com/lever/postings-api
 */

const API_TIMEOUT_MS = 8_000;

/** What a platform's API said about one posting. Null means it could not tell. */
export type AtsResult = { closed: false; fields: ParsedJobFields } | { closed: true } | null;

const GONE: AtsResult = { closed: true };

type JsonReply = { status: number; json: Record<string, unknown> | undefined };

async function fetchJson(apiUrl: string): Promise<JsonReply> {
  try {
    const res = await safeFetch(apiUrl, {
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
      headers: {
        Accept: "application/json",
        "User-Agent":
          "Mozilla/5.0 (compatible; MomentumJobTracker/1.0; +https://momentum-delta-five.vercel.app)",
      },
    });
    if (!(res.headers.get("content-type") ?? "").includes("json")) {
      await res.body?.cancel();
      return { status: 0, json: undefined };
    }
    return { status: res.status, json: asRecord(await res.json()) };
  } catch {
    return { status: 0, json: undefined };
  }
}

/** A JSON 404 is the API itself saying the posting is gone, not a blocked page. */
const isGone = (reply: JsonReply) => reply.status === 404;
const body = (reply: JsonReply) => (reply.status === 200 ? reply.json : undefined);

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

// ---------------------------------------------------------------------------
// Greenhouse
// ---------------------------------------------------------------------------

function greenhouseTarget(url: URL): { apiBase: string; tenant: string; id: string } | undefined {
  if (!/(^|\.)greenhouse\.io$/i.test(url.hostname)) return undefined;

  const segments = url.pathname.split("/").filter(Boolean);
  // .../<tenant>/jobs/<id>
  const jobsIdx = segments.indexOf("jobs");
  const tenant = jobsIdx > 0 ? segments[jobsIdx - 1] : segments[0];
  const id =
    jobsIdx >= 0 && segments[jobsIdx + 1]
      ? segments[jobsIdx + 1]
      : (url.searchParams.get("gh_jid") ?? undefined);

  if (!tenant || !id || !/^\d+$/.test(id)) return undefined;

  // EU-hosted boards have a parallel API host; fall back to the global one.
  const apiBase = /\.eu\.greenhouse\.io$/i.test(url.hostname)
    ? "https://boards-api.eu.greenhouse.io"
    : "https://boards-api.greenhouse.io";

  return { apiBase, tenant, id };
}

async function fromGreenhouse(url: URL): Promise<AtsResult> {
  const target = greenhouseTarget(url);
  if (!target) return null;

  const reply = await fetchJson(
    `${target.apiBase}/v1/boards/${target.tenant}/jobs/${target.id}?pay_transparency=true`,
  );
  if (isGone(reply)) return GONE;
  const json = body(reply);
  if (!json) return null;

  const role = cleanText(json.title);
  const location = cleanText(asRecord(json.location)?.name);
  if (!role && !location) return null;

  return found({
    role,
    location,
    company: cleanText(json.company_name) ?? slugToLabel(target.tenant),
    salary: greenhouseSalary(json.pay_input_ranges),
    description: descriptionToText(json.content),
  });
}

/**
 * Employers can list several ranges, usually one per location. The posting does
 * not say which applies to the user, so show the whole span.
 */
export function greenhouseSalary(value: unknown): string | undefined {
  const ranges = (Array.isArray(value) ? value : []).flatMap((entry) => {
    const range = asRecord(entry);
    const { min_cents: min, max_cents: max, currency_type: currency } = range ?? {};
    return typeof min === "number" && typeof max === "number" && typeof currency === "string" && max > 0
      ? [{ min: min / 100, max: max / 100, currency }]
      : [];
  });
  const first = ranges[0];
  if (!first) return undefined;

  const same = ranges.filter((range) => range.currency === first.currency);
  const min = Math.min(...same.map((range) => range.min));
  const max = Math.max(...same.map((range) => range.max));
  // The API has no pay period. No full-time salary is under 1,000 a year.
  const interval = max < 1000 ? "hourly" : "yearly";
  return formatSalaryDisplay({ min, max, currency: first.currency, interval, display: "" });
}

// ---------------------------------------------------------------------------
// Lever
// ---------------------------------------------------------------------------

function leverTarget(url: URL): { tenant: string; id: string } | undefined {
  if (!/(^|\.)lever\.co$/i.test(url.hostname)) return undefined;
  const segments = url.pathname.split("/").filter(Boolean);
  const tenant = segments[0];
  const id = segments[1];
  // Lever posting ids are UUIDs.
  if (!tenant || !id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return undefined;
  }
  return { tenant, id };
}

function leverSalary(range: Record<string, unknown> | undefined): string | undefined {
  if (!range) return undefined;
  const min = typeof range.min === "number" ? range.min : undefined;
  const max = typeof range.max === "number" ? range.max : undefined;
  if (min === undefined && max === undefined) return undefined;
  const currency = typeof range.currency === "string" ? range.currency : "USD";
  const symbol = currency === "USD" ? "$" : `${currency} `;
  const fmt = (n: number) => `${symbol}${n.toLocaleString("en-US")}`;
  const interval = typeof range.interval === "string" ? range.interval.toLowerCase() : "";
  const perYear = /year|annual/.test(interval) ? " / year" : "";
  if (min !== undefined && max !== undefined) return `${fmt(min)}–${fmt(max)}${perYear}`;
  return `${fmt((min ?? max)!)}${perYear}`;
}

/** Lever splits a posting into an intro, titled lists and a closing section. */
function leverDescription(json: Record<string, unknown>): string {
  const lists = (Array.isArray(json.lists) ? json.lists : []).map((entry) => {
    const list = asRecord(entry);
    return `<h3>${list?.text ?? ""}</h3><ul>${list?.content ?? ""}</ul>`;
  });
  return [json.description, ...lists, json.additional]
    .filter((part): part is string => typeof part === "string")
    .join("\n");
}

async function fromLever(url: URL): Promise<AtsResult> {
  const target = leverTarget(url);
  if (!target) return null;

  const reply = await fetchJson(
    `https://api.lever.co/v0/postings/${encodeURIComponent(target.tenant)}/${target.id}`,
  );
  if (isGone(reply)) return GONE;
  const json = body(reply);
  if (!json) return null;

  const role = cleanText(json.text);
  const categories = asRecord(json.categories);
  const location = cleanText(categories?.location);
  if (!role && !location) return null;

  return found({
    role,
    location,
    company: slugToLabel(target.tenant),
    salary: leverSalary(asRecord(json.salaryRange)),
    description: descriptionToText(leverDescription(json)),
  });
}

// ---------------------------------------------------------------------------
// Ashby
// ---------------------------------------------------------------------------

function ashbyTarget(url: URL): { tenant: string; id: string } | undefined {
  if (!/(^|\.)ashbyhq\.com$/i.test(url.hostname)) return undefined;
  const segments = url.pathname.split("/").filter(Boolean);
  const tenant = segments[0];
  const id = segments[1] ?? url.searchParams.get("ashby_jid") ?? undefined;
  if (!tenant || !id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return undefined;
  }
  return { tenant, id };
}

function cleanAshbyLocation(value: unknown): string | undefined {
  // Ashby prefixes some locations like "*HQ - San Francisco, CA".
  const text = cleanText(value);
  return text ? text.replace(/^\*?\s*(HQ\s*-\s*)?/i, "").trim() || undefined : undefined;
}

async function fromAshby(url: URL): Promise<AtsResult> {
  const target = ashbyTarget(url);
  if (!target) return null;

  // Ashby's public API has no get-one-by-id endpoint — it returns the whole
  // board, so we fetch it and find the posting matching the URL's job id.
  // A job missing from it may only be unlisted, so that is not proof it closed;
  // the page itself answers 404 for a closed one.
  const json = body(
    await fetchJson(
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(target.tenant)}?includeCompensation=true`,
    ),
  );
  const jobs = Array.isArray(json?.jobs) ? json!.jobs : [];
  const job = asRecord(jobs.find((j) => asRecord(j)?.id === target.id));
  if (!job) return null;

  const role = cleanText(job.title);
  if (!role) return null;

  return found({
    role,
    location: cleanAshbyLocation(job.location),
    company: slugToLabel(target.tenant),
    salary: cleanText(asRecord(job.compensation)?.compensationTierSummary),
    description: descriptionToText(job.descriptionHtml ?? job.descriptionPlain),
  });
}

// ---------------------------------------------------------------------------
// SmartRecruiters
// ---------------------------------------------------------------------------

function smartRecruitersTarget(url: URL): { company: string; id: string } | undefined {
  if (!/(^|\.)smartrecruiters\.com$/i.test(url.hostname)) return undefined;
  const segments = url.pathname.split("/").filter(Boolean);
  const company = segments[0];
  // Posting path is "<id>-<slug>" or just "<id>"; the id is the leading digits.
  const idMatch = segments[1]?.match(/^(\d{6,})/);
  if (!company || !idMatch) return undefined;
  return { company, id: idMatch[1]! };
}

async function fromSmartRecruiters(url: URL): Promise<AtsResult> {
  const target = smartRecruitersTarget(url);
  if (!target) return null;

  const reply = await fetchJson(
    `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(target.company)}/postings/${target.id}`,
  );
  if (isGone(reply)) return GONE;
  const json = body(reply);
  if (!json) return null;
  if (json.active === false) return GONE;

  const role = cleanText(json.name);
  const location = asRecord(json.location);
  const companyName = cleanText(asRecord(json.company)?.name) ?? slugToLabel(target.company);
  if (!role) return null;

  return found({
    role,
    location: cleanText(location?.fullLocation),
    company: companyName,
    description: descriptionToText(smartRecruitersDescription(json)),
  });
}

function smartRecruitersDescription(json: Record<string, unknown>): string {
  const sections = asRecord(asRecord(json.jobAd)?.sections) ?? {};
  return Object.values(sections)
    .map((value) => {
      const section = asRecord(value);
      return section?.text ? `<h3>${section.title ?? ""}</h3>${section.text}` : "";
    })
    .join("\n");
}

// ---------------------------------------------------------------------------
// Workday
// ---------------------------------------------------------------------------

/**
 * Workday's career pages are an empty shell that blocks readers, but the page
 * gets its content from a JSON endpoint on the same host:
 *   /en-US/<Site>/job/<Location>/<Role>_<Req>
 *   → /wday/cxs/<tenant>/<Site>/job/<Location>/<Role>_<Req>
 */
export function workdayApiUrl(url: URL): string | undefined {
  if (!/(^|\.)myworkdayjobs\.com$/i.test(url.hostname)) return undefined;
  const tenant = url.hostname.split(".")[0]!;
  const segments = url.pathname.split("/").filter(Boolean);
  if (/^[a-z]{2}(-[a-z]{2})?$/i.test(segments[0] ?? "")) segments.shift();

  const [site, kind, ...rest] = segments;
  const path = rest.join("/").replace(/\/apply(\/.*)?$/i, "");
  if (!site || !/^(job|details)$/i.test(kind ?? "") || !path) return undefined;
  return `https://${url.hostname}/wday/cxs/${tenant}/${site}/job/${path}`;
}

/** "US, CA, Santa Clara" → "Santa Clara, CA", the way other platforms say it. */
export function workdayLocation(value: unknown): string | undefined {
  const text = cleanText(value);
  const match = text?.match(/^(?:US|USA|United States),\s*([A-Z]{2}),\s*(.+)$/);
  return match ? `${match[2]}, ${match[1]}` : text;
}

async function fromWorkday(url: URL): Promise<AtsResult> {
  const apiUrl = workdayApiUrl(url);
  if (!apiUrl) return null;

  const reply = await fetchJson(apiUrl);
  if (isGone(reply)) return GONE;
  const posting = asRecord(body(reply)?.jobPostingInfo);
  const role = cleanText(posting?.title);
  if (!posting || !role) return null;
  if (posting.canApply === false) return GONE;

  return found({
    role,
    location: workdayLocation(posting.location),
    // Not hiringOrganization: that is a legal entity ("2100 NVIDIA USA").
    company: workdayCompanyFromUrl(url),
    description: descriptionToText(posting.jobDescription),
  });
}

function found(fields: ParsedJobFields): AtsResult {
  // Many employers state pay only in the description, as US pay laws require.
  const salary = fields.salary ?? extractSalaryFromText(fields.description);
  return {
    closed: false,
    fields: Object.fromEntries(
      Object.entries({ ...fields, salary }).filter(([, v]) => typeof v === "string" && v.length > 0),
    ) as ParsedJobFields,
  };
}

/**
 * Ask the platform's own API about a job URL. Null lets the caller fall back to
 * reading the page.
 */
export async function fetchFromAtsApi(rawUrl: string): Promise<AtsResult> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  return (
    (await fromGreenhouse(url)) ??
    (await fromLever(url)) ??
    (await fromAshby(url)) ??
    (await fromSmartRecruiters(url)) ??
    (await fromWorkday(url))
  );
}

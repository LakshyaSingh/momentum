import type { ParsedJobFields } from "@/lib/job-link/types";
import { cleanText, parseTitleTag, slugToLabel } from "@/lib/job-link/text-utils";

/**
 * Prototype-less on purpose — same hazard as BRAND_DOMAINS in lib/company-logo.ts.
 * These keys are hostnames and path slugs taken straight from a pasted job URL.
 * A key colliding with an `Object.prototype` member (`constructor`, `toString`,
 * `valueOf`, `hasOwnProperty`) would otherwise resolve to an inherited function
 * rather than a miss, and neither `??` nor `in` catches that: `Object` is not
 * nullish, and `in` walks the prototype chain too.
 */
const BRAND_COMPANY_NAMES: Record<string, string> = Object.assign(Object.create(null), {
  tesla: "Tesla",
  onezero: "OneZero",
});

function companyFromHostname(host: string): string | undefined {
  const hostParts = host.split(".");
  const brandHost =
    hostParts[0] === "www" || hostParts[0] === "apply" || hostParts[0] === "boards"
      ? hostParts[1]
      : hostParts[0];

  if (!brandHost || ["com", "io", "co", "org", "net", "jobs"].includes(brandHost)) {
    return undefined;
  }

  return BRAND_COMPANY_NAMES[brandHost] ?? slugToLabel(brandHost);
}

/**
 * Company for a Workday posting, from the URL alone.
 *
 * The tenant subdomain (`nvidia` in `nvidia.wd5.myworkdayjobs.com`) is the
 * reliable source. The career-site path segment often starts with the same
 * name in its proper casing ("NVIDIAExternalCareerSite"), so it is used only
 * to recover that casing — never as the company on its own, because it is
 * just as often a generic label ("External-Careers", "CORPORATE-CAREERS").
 */
export function workdayCompanyFromUrl(url: URL): string | undefined {
  const tenant = url.hostname.split(".")[0]?.toLowerCase();
  if (!tenant || tenant === "www" || /^wd\d+$/.test(tenant)) return undefined;

  const site = workdaySiteSegment(url.pathname);
  if (site && site.toLowerCase().startsWith(tenant)) {
    const cased = site.slice(0, tenant.length);
    // Keep the site's casing only when it carries information (NVIDIA, eBay);
    // an all-lowercase prefix adds nothing over the tenant label.
    if (cased !== cased.toLowerCase()) return cased;
  }
  return BRAND_COMPANY_NAMES[tenant] ?? slugToLabel(tenant);
}

/** The career-site segment: the one before `/job/`, skipping a locale. */
function workdaySiteSegment(pathname: string): string | undefined {
  const segments = pathname.split("/").filter(Boolean);
  const jobIndex = segments.findIndex((segment) => segment.toLowerCase() === "job");
  const candidates = jobIndex === -1 ? segments : segments.slice(0, jobIndex);
  return candidates.filter((segment) => !/^[a-z]{2}-[A-Z]{2}$/.test(segment)).pop();
}

/**
 * Turn a Workday location slug into a readable place:
 *   "US-CA-Santa-Clara"               -> "Santa Clara, CA"
 *   "USA-CA-Pleasanton"               -> "Pleasanton, CA"
 *   "San-Francisco-CA-United-States"  -> "San Francisco, CA"
 *   "IN-KA-Bangalore"                 -> "Bangalore, KA, IN"
 *   "London"                          -> "London"
 */
export function workdayLocationFromSlug(slug: string): string | undefined {
  const parts = decodeURIComponent(slug).split("-").filter(Boolean);
  if (parts.length === 0) return undefined;
  const isCode = (part: string) => /^[A-Z]{2,3}$/.test(part);

  // Country-State-City (Workday's most common shape; country may be US or USA).
  if (parts.length >= 3 && isCode(parts[0]!) && isCode(parts[1]!)) {
    const city = parts.slice(2).join(" ");
    return /^USA?$/.test(parts[0]!) ? `${city}, ${parts[1]}` : `${city}, ${parts[1]}, ${parts[0]}`;
  }

  // City-State-United-States.
  const words = [...parts];
  if (words.length >= 3 && words.slice(-2).join(" ").toLowerCase() === "united states") {
    words.splice(-2);
  }
  const last = words[words.length - 1]!;
  if (words.length >= 2 && isCode(last)) {
    return `${words.slice(0, -1).join(" ")}, ${last}`;
  }
  return words.join(" ");
}

export function parseWorkdayPath(pathname: string): ParsedJobFields {
  const match = pathname.match(/\/job\/([^/]+)\/([^/?#]+)/i);
  if (!match) {
    // Some postings omit the location segment: /job/<Title>_<ReqId>.
    const titleOnly = pathname.match(/\/job\/([^/?#]+)\/?$/i);
    return titleOnly ? { role: slugToLabel(titleOnly[1]!.replace(/_[A-Z0-9-]+$/i, "")) } : {};
  }

  const role = slugToLabel(match[2]!.replace(/_[A-Z0-9-]+$/i, ""));
  return { role, location: workdayLocationFromSlug(match[1]!) };
}

function parseSmartRecruiters(pathname: string): ParsedJobFields {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 2) return {};

  return {
    company: slugToLabel(segments[0]!),
    role: slugToLabel(segments.slice(1).join("-").replace(/-[a-f0-9]{8,}$/i, "")),
  };
}

function parseAppleJobs(pathname: string): ParsedJobFields {
  const match = pathname.match(/\/details\/[^/]+\/([^/?#]+)/i);
  if (!match?.[1]) return {};
  return { role: slugToLabel(match[1]) };
}

function parseLinkedIn(pathname: string, search: string): ParsedJobFields {
  const params = new URLSearchParams(search);
  const title = params.get("title");
  const company = params.get("company") ?? params.get("companyName");

  return {
    role: title ? cleanText(decodeURIComponent(title.replace(/\+/g, " "))) : undefined,
    company: company ? cleanText(decodeURIComponent(company.replace(/\+/g, " "))) : undefined,
  };
}

function parseIndeed(search: string): ParsedJobFields {
  const params = new URLSearchParams(search);
  const company = params.get("cmp") ?? params.get("from");
  return {
    company: company ? slugToLabel(decodeURIComponent(company)) : undefined,
  };
}

export function extractUrlFields(url: string): ParsedJobFields {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const segments = parsed.pathname.split("/").filter(Boolean);

    if (host.includes("greenhouse.io") && segments[0] && !/^\d+$/.test(segments[0])) {
      return { company: slugToLabel(segments[0]) };
    }

    if (host.includes("lever.co") && segments[0]) {
      return { company: slugToLabel(segments[0]) };
    }

    if (host.includes("ashbyhq.com") && segments[0]) {
      return { company: slugToLabel(segments[0]) };
    }

    if (host.includes("rippling.com") && segments.length >= 2 && segments[1] === "jobs") {
      return { company: slugToLabel(segments[0]!) };
    }

    const bamboohrMatch = host.match(/^([a-z0-9-]+)\.bamboohr\.com$/i);
    if (bamboohrMatch?.[1]) {
      const slug = bamboohrMatch[1].toLowerCase();
      return {
        company: BRAND_COMPANY_NAMES[slug] ?? slugToLabel(slug),
      };
    }

    if (host.endsWith("myworkdayjobs.com")) {
      return { ...parseWorkdayPath(parsed.pathname), company: workdayCompanyFromUrl(parsed) };
    }

    if (host.includes("smartrecruiters.com")) {
      return parseSmartRecruiters(parsed.pathname);
    }

    if (host.includes("jobs.apple.com")) {
      return parseAppleJobs(parsed.pathname);
    }

    if (host.includes("linkedin.com")) {
      return parseLinkedIn(parsed.pathname, parsed.search);
    }

    if (host.includes("indeed.com")) {
      return parseIndeed(parsed.search);
    }

    if (host.endsWith("tesla.com")) {
      return { company: "Tesla" };
    }

    if (host.startsWith("jobs.")) {
      const companyHost = host.slice("jobs.".length);
      return { company: slugToLabel(companyHost.split(".")[0] ?? companyHost) };
    }

    if (host.startsWith("careers.")) {
      const companyHost = host.slice("careers.".length);
      return { company: slugToLabel(companyHost.split(".")[0] ?? companyHost) };
    }

    if (segments.length >= 2 && /^(jobs|careers|openings|position|positions)$/i.test(segments[0]!)) {
      const company = slugToLabel(segments[1]!);
      const role = segments[2] ? slugToLabel(segments[2]) : undefined;
      return { company, role };
    }

    const company = companyFromHostname(host);
    if (company) return { company };
  } catch {
    return {};
  }

  return {};
}

export function enrichTitleWithUrl(titleFields: ParsedJobFields, url: string): ParsedJobFields {
  if (titleFields.company && titleFields.role) return titleFields;

  const urlFields = extractUrlFields(url);
  return {
    role: titleFields.role ?? urlFields.role,
    company: titleFields.company ?? urlFields.company,
    location: titleFields.location ?? urlFields.location,
  };
}

export function parseHeadingText(text: string, url: string): ParsedJobFields {
  return enrichTitleWithUrl(parseTitleTag(text), url);
}

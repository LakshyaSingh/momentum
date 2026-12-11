import { cleanText } from "@/lib/job-link/text-utils";
import { parseWorkdayPath, workdayCompanyFromUrl } from "@/lib/job-link/url-heuristics";
import type { AtsAdapter } from "@/lib/job-link/adapters/types";

/**
 * Workday postings live on `*.myworkdayjobs.com` or `*.wd5.myworkdayjobs.com`.
 * The role appears in the rendered HTML at `h1[data-automation-id="jobPostingHeader"]`.
 * The company is the tenant subdomain; role and location fall back to the path
 * (`/en-US/<Site>/job/<location>/<Role>_<ReqId>`) when the page isn't readable.
 */
export const workdayAdapter: AtsAdapter = {
  source: "ats:workday",

  match(url) {
    return /myworkdayjobs\.com$/i.test(url.hostname);
  },

  extract({ $, url }) {
    const role =
      cleanText($('h1[data-automation-id="jobPostingHeader"]').first().text()) ??
      cleanText($('[data-automation-id="jobPostingHeader"]').first().text());

    const location =
      cleanText($('[data-automation-id="locations"] [data-automation-id="location"]').first().text()) ??
      cleanText($('[data-automation-id="locations"]').first().text()) ??
      cleanText($('[data-automation-id="location"]').first().text());

    // Tenant subdomain is the company; the career-site path segment only
    // supplies its casing. Shared with the URL-only fallback so a page that
    // can't be fetched still names the company the same way.
    const fromPath = parseWorkdayPath(url.pathname);

    return {
      source: "ats:workday",
      fields: {
        role: role ?? fromPath.role,
        company: workdayCompanyFromUrl(url),
        location: location ?? fromPath.location,
      },
    };
  },
};

/**
 * What identifies a posting, taken from its link.
 *
 * The same job arrives under many URLs: tracking parameters, an /apply suffix,
 * the old and new Greenhouse hosts, a company page embedding the board. Where
 * the link carries the platform's own id, that id is the identity.
 */
export type JobKey = {
  key: string;
  /** Set when `key` is a platform's own job id, so equal means the same posting. */
  platform: string | null;
};

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TRACKING =
  /^(utm_.*|gh_src|lever-.*|ref|refid|src|source|trk|trackingid|fbclid|gclid|mc_[ce]id|originalsubdomain|position|pagenum|lang|locale)$/i;

export function jobKeyFromUrl(raw: string | null | undefined): JobKey | null {
  let url: URL;
  try {
    url = new URL((raw ?? "").trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = decodePath(url.pathname);
  const id = (platform: string, value: string | undefined | null): JobKey | null =>
    value ? { key: `${platform}:${value.toLowerCase()}`, platform } : null;

  const platformKey =
    id("greenhouse", numeric(url.searchParams.get("gh_jid"))) ??
    id("ashby", url.searchParams.get("ashby_jid")?.match(UUID)?.[0]) ??
    (/(^|\.)greenhouse\.io$/.test(host)
      ? id("greenhouse", path.match(/\/jobs\/(\d+)/)?.[1] ?? numeric(url.searchParams.get("token")))
      : null) ??
    (/(^|\.)lever\.co$/.test(host) ? id("lever", path.match(UUID)?.[0]) : null) ??
    (/(^|\.)ashbyhq\.com$/.test(host) ? id("ashby", path.match(UUID)?.[0]) : null) ??
    (/(^|\.)smartrecruiters\.com$/.test(host)
      ? id("smartrecruiters", path.match(/\/(\d{6,})(?:-|\/|$)/)?.[1])
      : null) ??
    (/(^|\.)myworkday(jobs|site)\.com$/.test(host)
      ? // Requisition numbers are only unique within one company.
        id(`workday/${host.split(".")[0]}`, path.match(/_([A-Z]*-?\d[\w-]*?)(?:-\d{1,2})?(?:\/apply.*)?\/?$/i)?.[1])
      : null) ??
    (/(^|\.)linkedin\.com$/.test(host)
      ? id(
          "linkedin",
          path.match(/\/jobs\/view\/(?:.*-)?(\d{6,})/)?.[1] ??
            numeric(url.searchParams.get("currentJobId")),
        )
      : null) ??
    (/(^|\.)indeed\.com$/.test(host)
      ? id("indeed", url.searchParams.get("jk") ?? url.searchParams.get("vjk"))
      : null);
  if (platformKey) return platformKey;

  const params = [...url.searchParams]
    .filter(([name]) => !TRACKING.test(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  const cleanPath = path.replace(/\/(apply|application)\/?$/i, "").replace(/\/+$/, "").toLowerCase();
  return { key: `${host}${cleanPath}${params ? `?${params}` : ""}`, platform: null };
}

function numeric(value: string | null): string | undefined {
  return value && /^\d{4,}$/.test(value) ? value : undefined;
}

function decodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";
import { Agent, fetch as undiciFetch, type RequestInit, type Response } from "undici";
import { JobParseError } from "@/lib/job-link/internal";
import { assertSafeJobUrl, isPublicAddress } from "@/lib/job-link/is-safe-url";

const MAX_REDIRECTS = 5;

/**
 * Resolve a name and refuse it if any answer is not public. The connection uses
 * the addresses returned here, so there is no second lookup that a hostile DNS
 * server could answer differently.
 */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some(({ address }) => !isPublicAddress(address))) {
      return callback(new Error("That URL is not allowed."), "", 0);
    }
    if (options.all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

const publicOnly = new Agent({ connect: { lookup: publicLookup } });

/**
 * `fetch` for addresses that came from a user. Redirects are followed by hand
 * because a redirect to a bare IP address never goes through the lookup.
 */
export async function safeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let target = assertSafeJobUrl(url);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await undiciFetch(target, {
      ...init,
      redirect: "manual",
      dispatcher: publicOnly,
    });
    const location = response.headers.get("location");
    if (response.status < 300 || response.status > 399 || !location) return response;

    await response.body?.cancel();
    target = assertSafeJobUrl(new URL(location, target).toString());
  }
  throw new JobParseError("network", "That link redirects too many times.");
}

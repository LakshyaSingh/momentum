import { BlockList, isIP } from "node:net";

/**
 * Guards for fetching a URL the user pasted. The server sits inside a network
 * the user does not, so a link must never reach a private address.
 *
 * Two layers use this file. `assertSafeJobUrl` checks the text of a URL, and
 * `safeFetch` checks the address each connection actually goes to: a public
 * name can point at a private address, and a page can redirect to one.
 */

const PRIVATE_IPV4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier-grade NAT, used inside cloud networks
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local, including cloud metadata
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3], // multicast, reserved and broadcast
] as const) {
  PRIVATE_IPV4.addSubnet(network, prefix, "ipv4");
}

const GLOBAL_IPV6 = new BlockList();
GLOBAL_IPV6.addSubnet("2000::", 3, "ipv6");

/** Global-looking ranges that wrap an IPv4 address or lead nowhere public. */
const SPECIAL_IPV6 = new BlockList();
SPECIAL_IPV6.addSubnet("2001::", 23, "ipv6"); // Teredo and other special use
SPECIAL_IPV6.addSubnet("2001:db8::", 32, "ipv6");
SPECIAL_IPV6.addSubnet("2002::", 16, "ipv6"); // 6to4

/** True only for an address on the public internet. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !PRIVATE_IPV4.check(address, "ipv4");
  if (family === 6) {
    return GLOBAL_IPV6.check(address, "ipv6") && !SPECIAL_IPV6.check(address, "ipv6");
  }
  return false;
}

const BLOCKED_NAME = /(^|\.)(localhost|local|internal|home\.arpa)$/;

export function assertSafeJobUrl(raw: string): URL {
  let parsed: URL;

  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error("Enter a valid job posting URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http(s) job links are supported.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Job links with embedded credentials are not allowed.");
  }

  // `URL` already normalises odd IPv4 spellings (2130706433, 0x7f.1). What is
  // left is the brackets around IPv6 and a trailing dot, which is still valid.
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  const blocked = isIP(hostname)
    ? !isPublicAddress(hostname)
    : BLOCKED_NAME.test(hostname) || !hostname.includes(".");
  if (blocked) throw new Error("That URL is not allowed.");

  return parsed;
}

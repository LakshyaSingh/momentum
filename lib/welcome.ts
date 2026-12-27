import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { HOME_LOAD_HEADER } from "@/lib/welcome-header";

/**
 * The first run (/welcome) is for people with nothing in their tracker.
 *
 * Whether someone needs it is read from their data, and the cookie only
 * remembers that this browser has asked or that they skipped. It holds the
 * user's id so a second account in the same browser gets its own first run.
 */
export const WELCOME_COOKIE = "momentum-welcome";
export const WELCOME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The same cookie as a `document.cookie` string. */
export const welcomeCookie = (userId: string) =>
  `${WELCOME_COOKIE}=${userId}; path=/; max-age=${WELCOME_COOKIE_MAX_AGE}; samesite=lax`;

/**
 * Does this request need the first run?
 *
 * Ask only from the app layout, which finishes before any of the page is sent.
 * Redirecting from the page itself happens after its loading state is already
 * on screen, and Next 15.1 then crashes in the browser (React error 310): a
 * white error screen for every new account before the first run appeared.
 */
export async function firstRunState(userId: string): Promise<"new" | "remember" | "done"> {
  // Only a real load of Home. Links to it are fetched ahead of time, and an
  // answer fetched before the first application was saved would be stale.
  if (!(await headers()).has(HOME_LOAD_HEADER)) return "done";
  if ((await cookies()).get(WELCOME_COOKIE)?.value === userId) return "done";
  return (await hasNothingLogged(userId)) ? "new" : "remember";
}

async function hasNothingLogged(userId: string): Promise<boolean> {
  const [application, queued] = await Promise.all([
    prisma.application.findFirst({ where: { userId }, select: { id: true } }),
    prisma.queuedJob.findFirst({ where: { userId }, select: { id: true } }),
  ]);
  return !application && !queued;
}

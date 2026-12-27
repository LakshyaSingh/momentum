import { prisma } from "@/lib/prisma";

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

export async function hasNothingLogged(userId: string): Promise<boolean> {
  const [application, queued] = await Promise.all([
    prisma.application.findFirst({ where: { userId }, select: { id: true } }),
    prisma.queuedJob.findFirst({ where: { userId }, select: { id: true } }),
  ]);
  return !application && !queued;
}

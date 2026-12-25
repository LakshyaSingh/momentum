import { prisma } from "@/lib/prisma";
import type { Listing } from "@/lib/job-link/listing";
import { parseJobLink } from "@/lib/job-link/extract-fields";

/** A posting is looked at again at most this often. */
const RECHECK_AFTER_MS = 24 * 60 * 60 * 1000;
/** Per request, so one long queue cannot outlast the function's time limit. */
const MAX_PER_CHECK = 12;
const CONCURRENCY = 4;

/** What to store after looking at a posting. Keeps the day it was first seen closed. */
export function listingUpdate(listing: Listing | undefined, closedAt: Date | null) {
  const linkCheckedAt = new Date();
  // Unreadable proves nothing either way, so the last known answer stands.
  if (!listing) return { linkCheckedAt };
  return { linkCheckedAt, closedAt: listing === "closed" ? (closedAt ?? linkCheckedAt) : null };
}

/**
 * Look again at queued postings not checked in the last day, oldest check
 * first, and return the ones whose label changed.
 *
 * Also fills in a description the first read missed: once a posting closes
 * there is no second chance.
 */
export async function checkQueuedLinks(userId: string): Promise<{ id: string; closed: boolean }[]> {
  const jobs = await prisma.queuedJob.findMany({
    where: {
      userId,
      OR: [
        { linkCheckedAt: null },
        { linkCheckedAt: { lt: new Date(Date.now() - RECHECK_AFTER_MS) } },
      ],
    },
    orderBy: { linkCheckedAt: { sort: "asc", nulls: "first" } },
    take: MAX_PER_CHECK,
    select: { id: true, jobLink: true, closedAt: true, jobDescription: true },
  });

  const changed: { id: string; closed: boolean }[] = [];
  const pending = [...jobs];
  const worker = async () => {
    for (let job = pending.shift(); job; job = pending.shift()) {
      const result = await parseJobLink(job.jobLink).catch(() => null);
      const update = listingUpdate(result?.listing, job.closedAt);
      const description = result?.ok ? result.fields.description : undefined;
      // updateMany: the row may have been applied to or removed meanwhile.
      await prisma.queuedJob.updateMany({
        where: { id: job.id, userId },
        data: { ...update, ...(!job.jobDescription && description && { jobDescription: description }) },
      });
      const closed = "closedAt" in update ? update.closedAt !== null : job.closedAt !== null;
      if (closed !== (job.closedAt !== null)) changed.push({ id: job.id, closed });
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return changed;
}

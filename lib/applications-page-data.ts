import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  applicationsOrderBy,
  buildApplicationsWhere,
  clampApplicationsPage,
  type ApplicationsQuery,
} from "@/lib/applications-list";

/** `?page=` is user input: keep `skip` in a range the database accepts. */
const MAX_REQUESTED_PAGE = 100_000;

/**
 * Everything the Applications page reads, sent as one batch.
 *
 * Through the pooled connection every standalone Prisma query costs four trips
 * to the database (BEGIN, DEALLOCATE ALL, the query, COMMIT). A batched
 * `$transaction` pays for the other three once, however many queries it holds.
 *
 * The rows are fetched for the requested page before the total is known. Only a
 * page past the end (a stale link, or rows deleted since) needs a second query.
 */
export async function loadApplicationsPage(
  userId: string,
  query: ApplicationsQuery,
  db: PrismaClient = prisma,
) {
  const where = buildApplicationsWhere(userId, query);
  const isFiltered = Boolean(query.search || query.statuses.length);

  const findRows = (page: number) =>
    db.application.findMany({
      where,
      orderBy: applicationsOrderBy(query),
      skip: (page - 1) * query.pageSize,
      take: query.pageSize,
    });

  const countAll = db.application.count({ where: { userId } });
  const requestedPage = Math.min(query.page, MAX_REQUESTED_PAGE);
  const requestedRows = findRows(requestedPage);
  // Loaded up front so the Applied/Queue toggle never touches the network —
  // see ApplicationsTabsView. The queue is small, so this doubles as its count.
  const findQueued = db.queuedJob.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });

  // With no filter applied the two counts are the same number, so skip one.
  const [totalAll, rows, queuedJobs, filteredCount] = isFiltered
    ? await db.$transaction([
        countAll,
        requestedRows,
        findQueued,
        db.application.count({ where }),
      ])
    : await db.$transaction([countAll, requestedRows, findQueued]);

  const filteredTotal = filteredCount ?? totalAll;
  const page = clampApplicationsPage(query.page, filteredTotal, query.pageSize);
  const apps = page === requestedPage ? rows : await findRows(page);

  return { totalAll, filteredTotal, page, apps, queuedJobs };
}

"use server";

import { randomUUID } from "node:crypto";
import { ApplicationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { findImportDuplicates } from "@/lib/applications/duplicates";
import { knownApplicationsForUser } from "@/lib/applications/service";
import { responseReceivedForStatus } from "@/lib/response-received";
import { resolveCompanyDomainCandidates } from "@/lib/company-logo";
import { revalidateAllApplicationSurfaces } from "@/lib/revalidate-applications";

export interface ImportRowInput {
  company: string;
  role: string;
  location?: string;
  jobLink?: string;
  applicationDate: string; // ISO string from client
  status: ApplicationStatus;
  salary?: string;
  recruiter?: string;
  referral?: string;
  notes?: string;
  followUpDate?: string;
  interviewStage?: string;
  offerStatus?: string;
}

/** Rows are named by their position in the list that was sent. */
export type ImportResult =
  | {
      ok: true;
      inserted: number;
      /** Already in the tracker, or repeated in the sheet. */
      duplicates: number[];
      failed: { index: number; reason: string }[];
    }
  | { ok: false; error: string };

// Batch the inserts so each transaction stays short. Bulk imports of ~1700+
// rows in a single transaction hit Supabase's pgbouncer limit and get killed
// with "Server has closed the connection".
const BATCH_SIZE = 200;

/** Why a row cannot be saved, or null when it can. */
function rowProblem(row: ImportRowInput): string | null {
  if (!row.company?.trim()) return "Missing company";
  if (!row.role?.trim()) return "Missing role";
  if (Number.isNaN(Date.parse(row.applicationDate))) return "Unreadable date applied";
  if (row.followUpDate && Number.isNaN(Date.parse(row.followUpDate))) {
    return "Unreadable follow-up date";
  }
  if (!Object.hasOwn(ApplicationStatus, row.status)) return "Unknown status";
  return null;
}

async function duplicateRows(userId: string, rows: ImportRowInput[]): Promise<Set<number>> {
  return findImportDuplicates(
    rows.map((row) => ({ ...row, applicationDate: new Date(row.applicationDate) })),
    await knownApplicationsForUser(userId),
  );
}

/** For the preview: which rows an import would leave out as already logged. */
export async function findRowsAlreadyLogged(rows: ImportRowInput[]): Promise<number[]> {
  const user = await requireUser();
  return [...(await duplicateRows(user.id, rows))];
}

/**
 * Duplicates are worked out again here rather than taken from the preview, so
 * importing the same sheet twice, in two tabs or after a failure part-way,
 * still adds each application once.
 */
export async function importApplications(
  rows: ImportRowInput[],
  { includeDuplicates = false }: { includeDuplicates?: boolean } = {},
): Promise<ImportResult> {
  try {
    const user = await requireUser();

    const failed: { index: number; reason: string }[] = [];
    const usable: { index: number; row: ImportRowInput }[] = [];
    rows.forEach((row, index) => {
      const reason = rowProblem(row);
      if (reason) failed.push({ index, reason });
      else usable.push({ index, row });
    });

    const repeated = includeDuplicates
      ? new Set<number>()
      : await duplicateRows(user.id, usable.map(({ row }) => row));
    const duplicates = usable.filter((_, i) => repeated.has(i)).map(({ index }) => index);
    const fresh = usable.filter((_, i) => !repeated.has(i));

    const toData = (r: ImportRowInput) => ({
      // Made here rather than by the database, so the status events can be
      // written alongside without reading the rows back.
      id: randomUUID(),
      userId: user.id,
      company: r.company,
      companyDomain:
        resolveCompanyDomainCandidates({ company: r.company, jobLink: r.jobLink })[0] ?? null,
      role: r.role,
      location: r.location ?? null,
      jobLink: r.jobLink ?? null,
      applicationDate: new Date(r.applicationDate),
      status: r.status,
      salary: r.salary ?? null,
      recruiter: r.recruiter ?? null,
      referral: r.referral ?? null,
      notes: r.notes ?? null,
      followUpDate: r.followUpDate ? new Date(r.followUpDate) : null,
      responseReceived: responseReceivedForStatus(r.status),
      interviewStage: r.interviewStage ?? null,
      offerStatus: r.offerStatus ?? null,
    });

    let inserted = 0;
    for (let i = 0; i < fresh.length; i += BATCH_SIZE) {
      const batch = fresh.slice(i, i + BATCH_SIZE);
      const data = batch.map(({ row }) => toData(row));
      try {
        await prisma.$transaction([
          prisma.application.createMany({ data }),
          prisma.statusEvent.createMany({
            data: data.map((a) => ({
              applicationId: a.id,
              status: a.status,
              occurredAt: a.applicationDate,
            })),
          }),
        ]);
        inserted += batch.length;
      } catch (err) {
        // The batches before this one are saved, so say exactly which rows are
        // not instead of failing the whole import.
        console.error("Import batch failed", err);
        failed.push(...batch.map(({ index }) => ({ index, reason: "Couldn’t be saved. Try again." })));
      }
    }

    if (inserted > 0) revalidateAllApplicationSurfaces(user.id);
    return { ok: true, inserted, duplicates, failed: failed.sort((a, b) => a.index - b.index) };
  } catch (err) {
    console.error("importApplications failed", err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Import failed",
    };
  }
}

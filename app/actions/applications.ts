"use server";

import { ApplicationStatus } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { after } from "next/server";
import { z } from "zod";
import { DATE_KEY } from "@/lib/utils";
import type { ApplicationInput, ApplicationUpdate } from "@/lib/validators";
import {
  addStatusEventForUser,
  createApplicationForUser,
  deleteApplicationForUser,
  deleteStatusEventForUser,
  moveStatusEventForUser,
  saveMissingDescription,
  transitionStatusForUser,
  updateApplicationForUser,
  type CreateApplicationResult,
  type HistoryResult,
} from "@/lib/applications/service";

export async function createApplication(
  input: ApplicationInput,
): Promise<CreateApplicationResult> {
  const user = await requireUser();
  const result = await createApplicationForUser(user.id, user.timezone, input);
  // Submitting does not wait for the page to be read, so it may have been too
  // early to have a description.
  if (result.ok && input.jobLink && !input.jobDescription) {
    const { id } = result;
    const { jobLink } = input;
    after(() => saveMissingDescription(id, jobLink));
  }
  return result;
}

export async function updateApplication(
  input: ApplicationUpdate,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  return updateApplicationForUser(user.id, user.timezone, input);
}

export async function deleteApplication(id: string) {
  const user = await requireUser();
  await deleteApplicationForUser(user.id, id);
  return { ok: true } as const;
}

export async function transitionStatus(id: string, status: ApplicationStatus) {
  const user = await requireUser();
  return transitionStatusForUser(user.id, id, status);
}

const Day = z.string().regex(DATE_KEY);
const AddStatusSchema = z.object({
  applicationId: z.string().min(1),
  status: z.nativeEnum(ApplicationStatus),
  day: Day,
  note: z.string().max(500).optional(),
});
const MoveStatusSchema = z.object({
  applicationId: z.string().min(1),
  eventId: z.string().min(1),
  day: Day,
});

const INVALID: HistoryResult = { ok: false, error: "Pick a date." };

export async function addStatusEvent(
  input: z.infer<typeof AddStatusSchema>,
): Promise<HistoryResult> {
  const user = await requireUser();
  const parsed = AddStatusSchema.safeParse(input);
  return parsed.success ? addStatusEventForUser(user.id, user.timezone, parsed.data) : INVALID;
}

export async function moveStatusEvent(
  input: z.infer<typeof MoveStatusSchema>,
): Promise<HistoryResult> {
  const user = await requireUser();
  const parsed = MoveStatusSchema.safeParse(input);
  return parsed.success ? moveStatusEventForUser(user.id, user.timezone, parsed.data) : INVALID;
}

export async function deleteStatusEvent(input: {
  applicationId: string;
  eventId: string;
}): Promise<HistoryResult> {
  const user = await requireUser();
  return deleteStatusEventForUser(user.id, user.timezone, input);
}

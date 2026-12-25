"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { dayOffKey, MAX_DAYS_OFF_LENGTH } from "@/lib/days-off";
import { prisma } from "@/lib/prisma";
import { revalidateAllApplicationSurfaces } from "@/lib/revalidate-applications";
import { addCalendarDaysToKey, DATE_KEY } from "@/lib/utils";

export type DayOffRow = { id: string; start: string; end: string };

const MAX_BREAKS = 100;

const Day = z.string().regex(DATE_KEY, "Pick a date");
const RangeSchema = z
  .object({ start: Day, end: Day })
  .refine(({ start, end }) => start <= end, { message: "The last day is before the first." })
  .refine(({ start, end }) => end < addCalendarDaysToKey(start, MAX_DAYS_OFF_LENGTH), {
    message: `A break can be up to ${MAX_DAYS_OFF_LENGTH} days.`,
  });

function revalidate(userId: string) {
  revalidateAllApplicationSurfaces(userId); // the streak depends on these
  revalidatePath("/settings");
}

export async function addDaysOff(input: {
  start: string;
  end: string;
}): Promise<{ ok: true; row: DayOffRow } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = RangeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Pick a date" };
  }
  try {
    if ((await prisma.dayOff.count({ where: { userId: user.id } })) >= MAX_BREAKS) {
      return { ok: false, error: "Remove an old break first." };
    }
    const created = await prisma.dayOff.create({
      data: {
        userId: user.id,
        startDate: new Date(parsed.data.start),
        endDate: new Date(parsed.data.end),
      },
    });
    revalidate(user.id);
    return {
      ok: true,
      row: { id: created.id, start: dayOffKey(created.startDate), end: dayOffKey(created.endDate) },
    };
  } catch (err) {
    console.error("addDaysOff failed", err);
    return { ok: false, error: "Couldn’t save those days. Try again." };
  }
}

export async function removeDaysOff(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  try {
    await prisma.dayOff.deleteMany({ where: { id, userId: user.id } });
    revalidate(user.id);
    return { ok: true };
  } catch (err) {
    console.error("removeDaysOff failed", err);
    return { ok: false, error: "Couldn’t remove that break. Try again." };
  }
}

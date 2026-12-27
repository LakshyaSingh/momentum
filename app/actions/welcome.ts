"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { WELCOME_COOKIE, WELCOME_COOKIE_MAX_AGE } from "@/lib/welcome";

const Goal = z.number().int().min(1).max(50);

/** Only the goal: `updatePreferences` would also overwrite the name and timezone. */
export async function setDailyGoal(goal: number): Promise<{ ok: boolean }> {
  const user = await requireUser();
  const parsed = Goal.safeParse(goal);
  if (!parsed.success) return { ok: false };
  try {
    await prisma.user.update({ where: { id: user.id }, data: { dailyGoal: parsed.data } });
    return { ok: true };
  } catch (err) {
    console.error("setDailyGoal failed", err);
    return { ok: false };
  }
}

/** Finished or skipped: Home stops sending this person to the first run. */
export async function finishWelcome(): Promise<void> {
  const user = await requireUser();
  (await cookies()).set(WELCOME_COOKIE, user.id, {
    maxAge: WELCOME_COOKIE_MAX_AGE,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}

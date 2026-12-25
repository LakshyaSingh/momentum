import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { toMatchSummary } from "@/lib/applications/duplicates";
import { findMatchesForUser } from "@/lib/applications/service";

const BodySchema = z.object({
  jobs: z
    .array(
      z.object({
        company: z.string().max(200).nullish(),
        role: z.string().max(300).nullish(),
        jobLink: z.string().max(2048).nullish(),
        applicationDate: z.coerce.date().optional(),
      }),
    )
    .max(1000),
});

/** For each job sent, the best match already in the tracker, or null. */
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = BodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

    const now = new Date();
    const matches = await findMatchesForUser(
      user.id,
      body.data.jobs.map((job) => ({ ...job, applicationDate: job.applicationDate ?? now })),
    );
    return NextResponse.json({
      matches: matches.map(([best]) => (best ? toMatchSummary(best) : null)),
    });
  } catch (error) {
    console.error("Match lookup failed", error);
    return NextResponse.json({ error: "Could not check for matches." }, { status: 500 });
  }
}

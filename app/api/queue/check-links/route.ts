import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { checkQueuedLinks } from "@/lib/queue-links";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Refresh the "Closed" labels on the queue. A route rather than a server
 * action: Next runs a page's actions one at a time, so a slow check would hold
 * up "Mark as applied".
 */
export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ changed: await checkQueuedLinks(user.id) });
  } catch (error) {
    console.error("Queue link check failed", error);
    return NextResponse.json({ error: "Could not check those links." }, { status: 500 });
  }
}

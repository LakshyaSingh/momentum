"use client";

import { useEffect, useState } from "react";
import type { MatchSummary } from "@/lib/applications/duplicates";
import { looksLikeHttpUrl } from "@/lib/job-link-client";

export type MatchQuery = {
  company?: string | null;
  role?: string | null;
  jobLink?: string | null;
  applicationDate?: string;
};

const DEBOUNCE_MS = 400;

const canMatch = (job: MatchQuery) =>
  Boolean((job.company?.trim() && job.role?.trim()) || looksLikeHttpUrl(job.jobLink ?? ""));

/**
 * The best match in the tracker for each job, in the same order. Advisory: a
 * failed lookup shows nothing rather than an error, and saving never waits.
 */
export function useApplicationMatches(
  jobs: MatchQuery[],
  enabled = true,
): (MatchSummary | null)[] {
  // Kept per job, so an answer is never shown against other values, and removing
  // one row from a list does not make every other row's note blink.
  const [known, setKnown] = useState<ReadonlyMap<string, MatchSummary | null>>(() => new Map());
  const key = enabled && jobs.some(canMatch) ? JSON.stringify(jobs) : "";

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/applications/matches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: `{"jobs":${key}}`,
          signal: controller.signal,
        });
        if (!res.ok) return;
        const { matches } = (await res.json()) as { matches: (MatchSummary | null)[] };
        const asked = JSON.parse(key) as MatchQuery[];
        setKnown(new Map(asked.map((job, i) => [JSON.stringify(job), matches[i] ?? null])));
      } catch {
        /* advisory only */
      }
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  return enabled ? jobs.map((job) => known.get(JSON.stringify(job)) ?? null) : [];
}

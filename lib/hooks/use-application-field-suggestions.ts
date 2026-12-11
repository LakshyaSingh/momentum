"use client";

import { useEffect, useState } from "react";
import { uniqueApplicationFieldValues } from "@/lib/applications-list";
import { warmApplicationsIndex } from "@/lib/applications-index-client";

type FieldSuggestions = { companies: string[]; roles: string[]; locations: string[] };

const EMPTY: FieldSuggestions = { companies: [], roles: [], locations: [] };

// Last values seen this page session, so a reopened form shows them at once.
let lastSuggestions: FieldSuggestions | null = null;

/**
 * Company, role and location suggestions for the application forms.
 *
 * Built from the warmed search index when the browser has it. Above
 * APPLICATIONS_CLIENT_INDEX_MAX the index is skipped, so the hook falls back
 * to /api/applications/field-suggestions, which returns only distinct values.
 */
export function useApplicationFieldSuggestions(): FieldSuggestions {
  const [suggestions, setSuggestions] = useState<FieldSuggestions>(lastSuggestions ?? EMPTY);

  useEffect(() => {
    let cancelled = false;

    async function load(): Promise<FieldSuggestions> {
      const data = await warmApplicationsIndex();
      if (!data.skipped) {
        return {
          companies: uniqueApplicationFieldValues(data.rows.map((row) => row.company)),
          roles: uniqueApplicationFieldValues(data.rows.map((row) => row.role)),
          locations: uniqueApplicationFieldValues(
            data.rows.map((row) => row.location).filter((value): value is string => Boolean(value)),
          ),
        };
      }
      const res = await fetch("/api/applications/field-suggestions", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load suggestions");
      return (await res.json()) as FieldSuggestions;
    }

    load()
      .then((next) => {
        lastSuggestions = next;
        if (!cancelled) setSuggestions(next);
      })
      .catch(() => {
        /* suggestions are optional */
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return suggestions;
}

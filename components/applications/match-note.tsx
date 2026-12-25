import Link from "next/link";
import { STATUS_LABELS } from "@/components/applications/status-pill";
import type { MatchSummary } from "@/lib/applications/duplicates";
import { cn, formatDate } from "@/lib/utils";

/** Amber for "you are about to log this twice", quiet for "you know this one". */
const tone = (match: MatchSummary) =>
  match.kind === "duplicate" ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground";

/** One line under a queued job. */
export function MatchLine({ match }: { match: MatchSummary }) {
  return (
    <span className={tone(match)}>
      {match.kind === "duplicate" ? "Already applied" : "Applied before"}{" "}
      <Link
        href={`/applications/${match.id}`}
        className="underline decoration-current/40 underline-offset-2 hover:decoration-current"
      >
        {formatDate(match.applicationDate)}
      </Link>{" "}
      · {STATUS_LABELS[match.status]}
    </span>
  );
}

/** Shown in the new-application form. A note, never a gate. */
export function MatchNotice({ match }: { match: MatchSummary }) {
  const duplicate = match.kind === "duplicate";
  return (
    <div
      role="status"
      className={cn(
        "rounded-xl border px-4 py-3 text-sm",
        duplicate
          ? "border-amber-500/30 bg-amber-500/[0.06] text-amber-800 dark:text-amber-200"
          : "border-border/60 bg-foreground/[0.03] text-muted-foreground",
      )}
    >
      {duplicate ? "This looks like one you already logged: " : "You applied to this role before: "}
      <span className="font-medium">{match.role}</span> at {match.company},{" "}
      {formatDate(match.applicationDate)} ({STATUS_LABELS[match.status]}).{" "}
      {duplicate
        ? "You can still add it as a separate application."
        : "This one will be logged as a new application."}{" "}
      <Link
        href={`/applications/${match.id}`}
        target="_blank"
        className="whitespace-nowrap font-medium underline underline-offset-2"
      >
        See that one
      </Link>
    </div>
  );
}

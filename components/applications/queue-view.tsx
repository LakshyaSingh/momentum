"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ExternalLink,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { DURATION_AMBIENT, EASE_OUT } from "@/lib/motion";
import { GlassCard } from "@/components/glass/glass-card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CompanyLogo } from "@/components/applications/company-logo";
import { QueueCapture } from "@/components/applications/queue-capture";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  QueuedJobForm,
  type QueuedJobFormIntent,
  type QueuedJobFormValues,
} from "@/components/applications/queued-job-form";
import {
  applyQueuedJob,
  deleteQueuedJob,
  deleteQueuedJobs,
  updateQueuedJob,
} from "@/app/actions/queued-jobs";
import {
  canApplyDirectly,
  daysWaiting,
  queuedJobLabel,
  waitingLabel,
  type QueuedJobRow,
} from "@/lib/queued-jobs";
import { asMessage } from "@/lib/job-link-client";
import { useMotivationStore } from "@/stores/motivation-store";
import { pickMotivationSeed } from "@/lib/motivation-seed";
import {
  clearApplicationsIndexWarmCache,
  warmApplicationsNavigation,
} from "@/lib/applications-index-client";
import { MatchLine } from "@/components/applications/match-note";
import { useApplicationMatches } from "@/lib/hooks/use-application-matches";
import { jobKeyFromUrl } from "@/lib/job-link/job-key";
import type { Listing } from "@/lib/job-link/listing";
import type { ParsedJobFields } from "@/lib/job-link/types";
import { cn } from "@/lib/utils";

type QueueViewProps = {
  serverRows: QueuedJobRow[];
  /** Both tabs stay mounted; lookups wait until this one is on screen. */
  active: boolean;
  /** Keeps the tab badge and header count in sync without a server round-trip. */
  onCountChange?: (count: number) => void;
};

export function QueueView({ serverRows, active, onCountChange }: QueueViewProps) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [rows, setRows] = useState<QueuedJobRow[]>(serverRows);
  const [enriching, setEnriching] = useState<Set<string>>(() => new Set());
  const [detailsFor, setDetailsFor] = useState<QueuedJobRow | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const trigger = useMotivationStore((s) => s.trigger);
  const queueMilestone = useMotivationStore((s) => s.queueMilestone);
  const dismissMotivation = useMotivationStore((s) => s.dismiss);
  // Rows removed optimistically while their apply is still saving. A refresh
  // from elsewhere in that window must not bring them back.
  const applyingIds = useRef(new Set<string>());

  // Rows created locally during this session are already in state; re-sync when
  // the server sends a new set (navigation, refresh, applying a job).
  const serverRowsRef = useRef(serverRows);
  useEffect(() => {
    if (serverRowsRef.current !== serverRows) {
      serverRowsRef.current = serverRows;
      setRows(serverRows.filter((r) => !applyingIds.current.has(r.id)));
    }
  }, [serverRows]);

  const matches = useApplicationMatches(
    rows.map(({ company, role, jobLink }) => ({ company, role, jobLink })),
    active,
  );

  // Once per visit, ask the server to look again at postings it has not checked
  // today. Labels appear when it answers; nothing waits for it.
  const linksChecked = useRef(false);
  const hasRows = rows.length > 0;
  useEffect(() => {
    if (!active || !hasRows || linksChecked.current) return;
    linksChecked.current = true;
    void (async () => {
      try {
        const res = await fetch("/api/queue/check-links", { method: "POST" });
        if (!res.ok) return;
        const { changed } = (await res.json()) as { changed: { id: string; closed: boolean }[] };
        const closed = new Map(changed.map((job) => [job.id, job.closed]));
        setRows((prev) =>
          prev.map((r) => (closed.has(r.id) ? { ...r, closed: closed.get(r.id)! } : r)),
        );
      } catch {
        /* the labels are a nicety */
      }
    })();
  }, [active, hasRows]);

  function isQueued(url: string) {
    const key = jobKeyFromUrl(url)?.key;
    return Boolean(key) && rows.some((r) => jobKeyFromUrl(r.jobLink)?.key === key);
  }

  useEffect(() => {
    onCountChange?.(rows.length);
  }, [rows.length, onCountChange]);

  // Derived from the live rows rather than trusted as-is, so an id whose row
  // was applied, removed, or replaced by a server re-sync never counts.
  const selectedIds = useMemo(
    () => rows.filter((r) => selected.has(r.id)).map((r) => r.id),
    [rows, selected],
  );
  const selectedCount = selectedIds.length;
  const allSelected = rows.length > 0 && selectedCount === rows.length;

  function toggleSelected(id: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)));
  }

  /**
   * Not optimistic, unlike the single-row Remove: the confirm dialog stays open
   * with a pending button until the server answers, so a failure leaves the
   * list and the selection exactly as they were for a retry.
   */
  async function handleBulkDelete() {
    const ids = selectedIds;
    if (ids.length === 0) return;
    setBulkDeleting(true);
    try {
      const res = await deleteQueuedJobs(ids);
      if (!res.ok) {
        toast.error(asMessage(res.error, "Couldn't delete those jobs. Try again."));
        return;
      }
      const removed = new Set(ids);
      setRows((prev) => prev.filter((r) => !removed.has(r.id)));
      setSelected(new Set());
      setConfirmingBulkDelete(false);
      toast.success(`Deleted ${jobCount(ids.length)}`);
      router.refresh();
    } catch (err) {
      console.error("Bulk delete failed", err);
      toast.error("Couldn't delete those jobs. Try again.");
    } finally {
      setBulkDeleting(false);
    }
  }

  const markEnriching = useCallback((id: string, on: boolean) => {
    setEnriching((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  /**
   * Run the full page parse and fold the result back into the row.
   *
   * Split out from creation on purpose: `/api/jobs/parse` fetches the posting
   * and can take upwards of ten seconds, which would destroy the capture loop
   * if it ran inline.
   */
  const enrich = useCallback(
    async (row: QueuedJobRow, { quiet = true }: { quiet?: boolean } = {}) => {
      markEnriching(row.id, true);
      try {
        const response = await fetch("/api/jobs/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: row.jobLink }),
        });
        const data = (await response.json().catch(() => ({}))) as {
          fields?: ParsedJobFields;
          listing?: Listing;
          error?: unknown;
        };

        if ((!response.ok || !data.fields) && !data.listing) {
          if (!quiet) {
            toast.error(asMessage(data.error, "Couldn't read that job posting."));
          }
          return;
        }

        const res = await updateQueuedJob({
          id: row.id,
          company: data.fields?.company,
          role: data.fields?.role,
          location: data.fields?.location,
          salary: data.fields?.salary,
          jobDescription: data.fields?.description,
          listing: data.listing,
        });
        if (!res.ok) {
          if (!quiet) toast.error(asMessage(res.error, "Couldn't update that row."));
          return;
        }

        setRows((prev) => prev.map((r) => (r.id === res.job.id ? res.job : r)));
        if (!quiet) toast.success("Details updated");
      } catch (err) {
        console.error("Queue enrichment failed", err);
        if (!quiet) toast.error("Couldn't read that job posting.");
      } finally {
        markEnriching(row.id, false);
      }
    },
    [markEnriching],
  );

  function handleCreated(row: QueuedJobRow) {
    setRows((prev) => [row, ...prev]);
    void enrich(row);
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }

  /**
   * Mark a queued job as applied, optimistically — the same feel as adding an
   * application directly (see `saveCreate` in application-form.tsx).
   *
   * The row leaves the list and the motivation banner opens on the click,
   * with locally picked seeds; the promotion saves underneath. A streak
   * milestone is only known once the server answers, so it is queued then and
   * plays after the banner closes. If the save fails the banner closes, the
   * row comes back where it was, and a toast says why.
   *
   * `prepare` runs first on the server side of the wait, for "Save & mark as
   * applied", whose details must be stored before the promotion reads them.
   */
  function handleApply(row: QueuedJobRow, prepare?: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    const index = rows.findIndex((r) => r.id === row.id);
    applyingIds.current.add(row.id);
    removeRow(row.id);
    const seed = pickMotivationSeed();
    try {
      trigger({ quoteSeed: seed.quoteId, milestone: null, streak: 0 });
    } catch (err) {
      console.error("Motivation overlay failed", err);
    }

    void (async () => {
      let error: string | null = null;
      try {
        const prepared = prepare ? await prepare() : { ok: true as const };
        if (!prepared.ok) {
          error = asMessage(prepared.error, "Couldn't save those details.");
        } else {
          const res = await applyQueuedJob({ id: row.id });
          if (!res.ok) {
            error = asMessage(res.error, "Couldn't apply that job.");
          } else {
            queueMilestone(res.milestone, res.currentStreak);
            toast.success(`Marked ${queuedJobLabel(row)} as applied`);
            clearApplicationsIndexWarmCache();
            router.refresh();
            warmApplicationsNavigation(router, { forceIndex: true });
          }
        }
      } catch {
        error = "Could not reach the server.";
      } finally {
        applyingIds.current.delete(row.id);
      }

      if (error) {
        dismissMotivation();
        toast.error(`${queuedJobLabel(row)} wasn’t marked as applied. ${error}`);
        setRows((prev) => {
          if (prev.some((r) => r.id === row.id)) return prev;
          const next = [...prev];
          next.splice(Math.min(Math.max(index, 0), next.length), 0, row);
          return next;
        });
        // Re-read the queue so the restored row shows what the server holds
        // (for "Save & mark as applied", the details may have saved even
        // though the promotion did not).
        router.refresh();
      }
    })();
  }

  async function handleDelete(row: QueuedJobRow) {
    removeRow(row.id);
    const res = await deleteQueuedJob(row.id);
    if (!res.ok) {
      toast.error(asMessage(res.error, "Couldn't remove that row."));
      setRows((prev) => [row, ...prev]);
      return;
    }
    router.refresh();
  }

  /**
   * Save the details the user just filled in.
   *
   * "Save" keeps the row queued — the whole point of this form is that filling
   * in a company and role is not the same as having applied. "Save & mark as
   * applied" then runs the ordinary promotion, so both outcomes go through the
   * exact same code path as the row button rather than a parallel one.
   */
  async function handleDetailsSubmit(
    row: QueuedJobRow,
    values: QueuedJobFormValues,
    intent: QueuedJobFormIntent,
  ) {
    if (intent !== "save") {
      // Close the form and celebrate now; the details save, then the
      // promotion, run behind the banner.
      setDetailsFor(null);
      handleApply({ ...row, ...values } as QueuedJobRow, async () => {
        const saved = await updateQueuedJob({ id: row.id, ...values });
        return saved.ok ? { ok: true } : { ok: false, error: saved.error };
      });
      return;
    }

    const res = await updateQueuedJob({ id: row.id, ...values });
    if (!res.ok) {
      toast.error(asMessage(res.error, "Couldn't save those details."));
      return;
    }

    setRows((prev) => prev.map((r) => (r.id === res.job.id ? res.job : r)));
    setDetailsFor(null);

    toast.success("Details saved");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <QueueCapture onCreated={handleCreated} isQueued={isQueued} />

      {rows.length === 0 ? (
        <GlassCard className="p-10 text-center">
          <p className="text-sm font-medium">Nothing to apply to yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Paste a job link above while you&rsquo;re browsing. Apply to them all in
            one sitting later.
          </p>
        </GlassCard>
      ) : (
        <GlassCard className="overflow-hidden p-0">
          <div className="flex min-h-12 items-center gap-3 border-b border-border/60 px-4 py-2">
            <Checkbox
              id="queue-select-all"
              checked={allSelected ? true : selectedCount > 0 ? "indeterminate" : false}
              onCheckedChange={toggleSelectAll}
              aria-label={allSelected ? "Deselect all jobs" : "Select all jobs"}
            />
            <label
              htmlFor="queue-select-all"
              className="cursor-pointer select-none text-xs text-muted-foreground"
              aria-live="polite"
            >
              {selectedCount === 0
                ? "Select all"
                : `${selectedCount} of ${rows.length} selected`}
            </label>
            {selectedCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto text-danger hover:text-danger"
                onClick={() => setConfirmingBulkDelete(true)}
              >
                <Trash2 className="size-3.5" />
                {allSelected ? "Delete all" : `Delete ${selectedCount}`}
              </Button>
            )}
          </div>
          <ul className="divide-y divide-border/60">
            <AnimatePresence initial={false}>
            {rows.map((row, index) => {
              const match = matches[index];
              const isEnriching = enriching.has(row.id);
              const ready = canApplyDirectly(row);
              const days = daysWaiting(row.createdAt);

              return (
                <motion.li
                  key={row.id}
                  layout={!reduceMotion}
                  /*
                   * Applying a queued job removes it from this list. Without an
                   * exit the row vanishes mid-click and everything below snaps
                   * upward, which reads as a glitch rather than as the job
                   * moving on. It leaves to the right, toward Applied, and the
                   * survivors close the gap instead of teleporting.
                   */
                  exit={
                    reduceMotion
                      ? { opacity: 0 }
                      : { opacity: 0, transform: "translateX(28px)" }
                  }
                  transition={{ duration: DURATION_AMBIENT, ease: EASE_OUT }}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 transition-opacity"
                >
                  <Checkbox
                    checked={selected.has(row.id)}
                    onCheckedChange={(checked) => toggleSelected(row.id, checked === true)}
                    aria-label={`Select ${queuedJobLabel(row)}`}
                  />

                  <CompanyLogo
                    company={row.company ?? ""}
                    jobLink={row.jobLink}
                    companyDomain={row.companyDomain}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium">
                        {queuedJobLabel(row)}
                      </span>
                      <a
                        href={row.jobLink}
                        target="_blank"
                        rel="noreferrer noopener"
                        onClick={(event) => event.stopPropagation()}
                        className="shrink-0 text-muted-foreground/60 transition-colors hover:text-foreground"
                        aria-label="Open job posting"
                      >
                        <ExternalLink className="size-3.5" />
                      </a>
                      {row.closed && (
                        <span className={cn(CLOSED_LABEL, "hidden sm:inline")}>Closed</span>
                      )}
                      {isEnriching && (
                        <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground/60" />
                      )}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {row.role?.trim() ||
                        (isEnriching ? "Reading posting…" : "No role yet")}
                      {row.location ? ` · ${row.location}` : ""}
                    </p>
                    {match && (
                      <p className="mt-0.5 hidden text-xs sm:block">
                        <MatchLine match={match} />
                      </p>
                    )}
                  </div>

                  <span
                    className={cn(
                      "hidden shrink-0 text-xs sm:block",
                      days >= 5 ? "text-foreground/70" : "text-muted-foreground",
                    )}
                  >
                    {waitingLabel(days)}
                  </span>

                  {ready ? (
                    <Button
                      size="sm"
                      className="shrink-0 whitespace-nowrap"
                      onClick={() => handleApply(row)}
                    >
                      Mark as applied
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDetailsFor(row)}
                    >
                      Add details
                    </Button>
                  )}

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Row actions">
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-[12rem]" liquidGlass>
                      <DropdownMenuItem onClick={() => setDetailsFor(row)}>
                        Mark applied, with details…
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => void enrich(row, { quiet: false })}
                        disabled={isEnriching}
                      >
                        <RefreshCw className="mr-2 size-3.5" />
                        Re-read link
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => void handleDelete(row)}
                        className="text-danger focus:text-danger"
                      >
                        <Trash2 className="mr-2 size-3.5" />
                        Remove
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* The name has no room to share on a phone, so there these
                      get a line of their own under the row. */}
                  {(row.closed || match) && (
                    <p className="flex basis-full flex-wrap items-center gap-x-2 gap-y-1 pl-[68px] text-xs sm:hidden">
                      {row.closed && <span className={CLOSED_LABEL}>Closed</span>}
                      {match && <MatchLine match={match} />}
                    </p>
                  )}
                </motion.li>
              );
            })}
            </AnimatePresence>
          </ul>
        </GlassCard>
      )}

      <Sheet
        open={detailsFor !== null}
        onOpenChange={(open) => {
          if (!open) setDetailsFor(null);
        }}
      >
        <SheetContent
          side="right"
          header={
            <SheetHeader>
              <SheetTitle>Add details</SheetTitle>
              <SheetDescription>
                We couldn&rsquo;t read this posting. Fill in what&rsquo;s missing and keep
                it queued, or mark it applied now.
              </SheetDescription>
            </SheetHeader>
          }
        >
          <div className="pt-2">
            {detailsFor && (
              <QueuedJobForm
                row={detailsFor}
                onCancel={() => setDetailsFor(null)}
                onSubmit={(values, intent) =>
                  handleDetailsSubmit(detailsFor, values, intent)
                }
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={confirmingBulkDelete}
        onOpenChange={setConfirmingBulkDelete}
        title={
          allSelected
            ? `Delete all ${jobCount(selectedCount)}?`
            : `Delete ${jobCount(selectedCount)}?`
        }
        description={`${
          selectedCount === 1 ? "It" : "They"
        }’ll be permanently removed from To apply. Your logged applications aren’t affected. This can’t be undone.`}
        confirmLabel={`Delete ${jobCount(selectedCount)}`}
        pendingLabel="Deleting…"
        pending={bulkDeleting}
        onConfirm={() => void handleBulkDelete()}
      />
    </div>
  );
}

/** Keep in step with the copy in primary-route-glass-scenes.tsx. */
const CLOSED_LABEL =
  "shrink-0 rounded-full border border-border/70 px-2 text-xs leading-5 text-muted-foreground";

function jobCount(n: number) {
  return `${n} ${n === 1 ? "job" : "jobs"}`;
}

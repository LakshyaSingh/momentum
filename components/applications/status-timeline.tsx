"use client";

import { useState, useTransition } from "react";
import type { ApplicationStatus } from "@prisma/client";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  addStatusEvent,
  deleteStatusEvent,
  moveStatusEvent,
} from "@/app/actions/applications";
import { STATUS_LABELS, STATUS_ORDER } from "@/components/applications/status-pill";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  clearApplicationsIndexWarmCache,
  warmApplicationsNavigation,
} from "@/lib/applications-index-client";
import { formatDate, isoDateKeyInTimezone } from "@/lib/utils";

export type TimelineEvent = {
  id: string;
  status: ApplicationStatus;
  occurredAt: string;
  note: string | null;
};

type HistoryResult = Awaited<ReturnType<typeof addStatusEvent>>;

/** An application's history, where steps can be added late, redated or removed. */
export function StatusTimeline({
  applicationId,
  events,
  timeZone,
}: {
  applicationId: string;
  events: TimelineEvent[];
  timeZone: string;
}) {
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<"add" | string | null>(null);
  const [removing, setRemoving] = useState<TimelineEvent | null>(null);
  const today = isoDateKeyInTimezone(new Date(), timeZone);

  function run(action: () => Promise<HistoryResult>, done: string) {
    start(async () => {
      const res = await action().catch(
        (): HistoryResult => ({ ok: false, error: "Could not reach the server." }),
      );
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setOpen(null);
      setRemoving(null);
      toast.success(done);
      clearApplicationsIndexWarmCache();
      warmApplicationsNavigation(undefined, { forceIndex: true });
    });
  }

  return (
    <>
      <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Timeline</h2>
        {open !== "add" && (
          <Button variant="outline" size="sm" onClick={() => setOpen("add")}>
            <Plus className="size-3.5" /> Add a step
          </Button>
        )}
      </div>

      {open === "add" && (
        <AddStep
          today={today}
          pending={pending}
          onCancel={() => setOpen(null)}
          onAdd={(step) => run(() => addStatusEvent({ applicationId, ...step }), "Added to the timeline")}
        />
      )}

      <ol className="space-y-2 md:space-y-4">
        {events.map((event, i) => (
          <li key={event.id} className="relative pl-6">
            <span className="absolute left-0 top-4 size-3 md:top-2.5 rounded-full bg-foreground/80" />
            {i < events.length - 1 && (
              <span className="absolute left-[5px] top-7 h-full w-px md:top-[22px] bg-border" />
            )}
            <div className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 md:min-h-8">
              <span className="font-medium">{STATUS_LABELS[event.status]}</span>
              {open === event.id ? (
                <MoveStep
                  label={STATUS_LABELS[event.status]}
                  day={isoDateKeyInTimezone(new Date(event.occurredAt), timeZone)}
                  today={today}
                  pending={pending}
                  onCancel={() => setOpen(null)}
                  onMove={(day) =>
                    run(
                      () => moveStatusEvent({ applicationId, eventId: event.id, day }),
                      "Date changed",
                    )
                  }
                />
              ) : (
                <>
                  <span className="text-xs text-muted-foreground">
                    {formatDate(event.occurredAt, { timeZone })}
                  </span>
                  <span className="ml-auto flex">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-11 text-muted-foreground md:size-8"
                      aria-label={`Change the date of ${STATUS_LABELS[event.status]}`}
                      onClick={() => setOpen(event.id)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    {events.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="size-11 text-muted-foreground md:size-8"
                        aria-label={`Remove ${STATUS_LABELS[event.status]}`}
                        onClick={() => setRemoving(event)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </span>
                </>
              )}
            </div>
            {event.note && <p className="mt-1 text-sm text-muted-foreground">{event.note}</p>}
          </li>
        ))}
      </ol>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(next) => !next && setRemoving(null)}
        title={removing ? `Remove ${STATUS_LABELS[removing.status]}?` : ""}
        description="This step leaves the timeline and your analytics. The application’s status becomes the latest step that’s left. This can’t be undone."
        confirmLabel="Remove step"
        pendingLabel="Removing…"
        pending={pending}
        onConfirm={() =>
          removing &&
          run(() => deleteStatusEvent({ applicationId, eventId: removing.id }), "Step removed")
        }
      />
    </>
  );
}

function AddStep({
  today,
  pending,
  onAdd,
  onCancel,
}: {
  today: string;
  pending: boolean;
  onAdd: (step: { status: ApplicationStatus; day: string; note?: string }) => void;
  onCancel: () => void;
}) {
  const [status, setStatus] = useState<ApplicationStatus>("RECRUITER_SCREEN");
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");

  return (
    <form
      className="mb-6 space-y-4 rounded-2xl border border-border/60 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        onAdd({ status, day, note: note.trim() || undefined });
      }}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label id="step-status">What happened</Label>
          <Select value={status} onValueChange={(value) => setStatus(value as ApplicationStatus)}>
            <SelectTrigger aria-labelledby="step-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_ORDER.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="step-day">When</Label>
          <Input
            id="step-day"
            type="date"
            required
            max={today}
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="step-note">Note (optional)</Label>
        <Input
          id="step-note"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Adding…" : "Add step"}
        </Button>
      </div>
    </form>
  );
}

function MoveStep({
  label,
  day: initial,
  today,
  pending,
  onMove,
  onCancel,
}: {
  label: string;
  day: string;
  today: string;
  pending: boolean;
  onMove: (day: string) => void;
  onCancel: () => void;
}) {
  const [day, setDay] = useState(initial);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (day === initial) onCancel();
        else onMove(day);
      }}
    >
      <Input
        type="date"
        required
        max={today}
        aria-label={`Date of ${label}`}
        className="h-9 w-auto"
        value={day}
        onChange={(event) => setDay(event.target.value)}
      />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
        Cancel
      </Button>
    </form>
  );
}

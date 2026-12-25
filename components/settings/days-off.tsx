"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { addDaysOff, removeDaysOff, type DayOffRow } from "@/app/actions/days-off";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/utils";

const dayLabel = (key: string) => formatDate(`${key}T00:00:00.000Z`, { timeZone: "UTC" });

function rangeLabel({ start, end }: DayOffRow) {
  return start === end ? dayLabel(start) : `${dayLabel(start)} – ${dayLabel(end)}`;
}

const latestFirst = (rows: DayOffRow[]) =>
  [...rows].sort((a, b) => b.start.localeCompare(a.start));

export function DaysOff({ initial, today }: { initial: DayOffRow[]; today: string }) {
  const [rows, setRows] = useState(() => latestFirst(initial));
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [pending, startTransition] = useTransition();

  function add() {
    startTransition(async () => {
      const res = await addDaysOff({ start, end });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setRows((prev) => latestFirst([...prev, res.row]));
      toast.success("Days off saved. Your streak will wait for you.");
    });
  }

  function remove(row: DayOffRow) {
    startTransition(async () => {
      const res = await removeDaysOff(row.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setRows((prev) => prev.filter(({ id }) => id !== row.id));
      toast.success(`Removed ${rangeLabel(row)}`);
    });
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Days off</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Planned breaks don&apos;t end your streak. They don&apos;t add to it either, unless you
          apply anyway.
        </p>
      </div>

      <form
        className="flex flex-col gap-4 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="days-off-start">First day</Label>
          <Input
            id="days-off-start"
            type="date"
            required
            value={start}
            onChange={(event) => {
              const next = event.target.value;
              setStart(next);
              if (next > end) setEnd(next);
            }}
          />
        </div>
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="days-off-end">Last day</Label>
          <Input
            id="days-off-end"
            type="date"
            required
            min={start}
            value={end}
            onChange={(event) => setEnd(event.target.value)}
          />
        </div>
        <Button type="submit" variant="outline" className="h-11" disabled={pending}>
          Add days off
        </Button>
      </form>

      {rows.length > 0 && (
        <ul className="divide-y divide-border/60 border-t border-border/60">
          {rows.map((row) => (
            <li key={row.id} className="flex min-h-12 items-center gap-3 py-1 text-sm">
              <span>{rangeLabel(row)}</span>
              {row.start <= today && today <= row.end && (
                <span className="text-xs text-muted-foreground">Now</span>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                className="ml-auto size-11 text-muted-foreground md:size-8"
                aria-label={`Remove ${rangeLabel(row)}`}
                disabled={pending}
                onClick={() => remove(row)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

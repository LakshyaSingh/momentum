"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Popover, PopoverContent, PopoverAnchor } from "@/components/ui/popover";
import { GlassCard } from "@/components/glass/glass-card";
import { StatusPill } from "@/components/applications/status-pill";
import { isoDateKey } from "@/lib/utils";
import type { HeatmapApplication } from "@/lib/calendar-data";

export type { HeatmapApplication };

/** Width of the Mon/Wed/Fri label column; month labels start after it. */
const WEEKDAY_GUTTER = 30;

interface ContributionHeatmapProps {
  /** Sorted asc by applicationDate */
  applications: HeatmapApplication[];
  /** Planned breaks, as YYYY-MM-DD keys. */
  daysOff: string[];
  weeks?: number;
}

type HeatmapCell = {
  date: Date;
  key: string;
  count: number;
  apps: HeatmapApplication[];
  dayOff: boolean;
};

function intensity(count: number) {
  if (count === 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function dayLabel(cell: HeatmapCell) {
  const date = cell.date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  if (cell.dayOff && cell.count === 0) return `${date}: day off`;
  return `${date}: ${cell.count} application${cell.count === 1 ? "" : "s"}`;
}

const INTENSITY_CLASSES = [
  "bg-foreground/5",
  "bg-foreground/15",
  "bg-foreground/30",
  "bg-foreground/55",
  "bg-foreground/85",
];

/** An outline: nothing was logged, and nothing was meant to be. */
const DAY_OFF_CLASS = "ring-1 ring-inset ring-foreground/25";

export function ContributionHeatmap({ applications, daysOff, weeks = 53 }: ContributionHeatmapProps) {
  const [selected, setSelected] = useState<HeatmapCell | null>(null);
  /**
   * The one day that takes Tab focus (roving tabindex). The grid is a single
   * Tab stop, not 371 of them; arrow keys move between days inside it.
   * Null means "today", resolved below once the grid exists.
   */
  const [active, setActive] = useState<{ week: number; day: number } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const byDay = useMemo(() => {
    const map = new Map<string, HeatmapApplication[]>();
    for (const app of applications) {
      const key = isoDateKey(new Date(app.applicationDate));
      const existing = map.get(key) ?? [];
      existing.push(app);
      map.set(key, existing);
    }
    return map;
  }, [applications]);

  const cells = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    const dayOffset = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - dayOffset - (weeks - 1) * 7);

    const off = new Set(daysOff);
    const grid: HeatmapCell[][] = [];
    for (let w = 0; w < weeks; w++) {
      const col: HeatmapCell[] = [];
      for (let d = 0; d < 7; d++) {
        const date = new Date(start);
        date.setDate(date.getDate() + w * 7 + d);
        if (date > today) {
          col.push({ date, key: "future", count: -1, apps: [], dayOff: false });
        } else {
          const key = isoDateKey(date);
          const apps = byDay.get(key) ?? [];
          col.push({ date, key, count: apps.length, apps, dayOff: off.has(key) });
        }
      }
      grid.push(col);
    }
    return grid;
  }, [byDay, daysOff, weeks]);

  const monthLabels = useMemo(() => {
    const labels: { weekIndex: number; label: string }[] = [];
    let lastMonth = -1;
    cells.forEach((col, index) => {
      const first = col[0]!;
      if (first.date.getMonth() !== lastMonth && index > 0 && index < cells.length - 1) {
        labels.push({
          weekIndex: index,
          label: first.date.toLocaleDateString("en-US", { month: "short" }),
        });
        lastMonth = first.date.getMonth();
      }
      if (index === 0) lastMonth = first.date.getMonth();
    });
    return labels;
  }, [cells]);

  // Today is the last real cell in the last week.
  const todayPos = useMemo(() => {
    const week = cells.length - 1;
    const col = cells[week] ?? [];
    let day = col.length - 1;
    while (day > 0 && col[day]!.count < 0) day--;
    return { week, day };
  }, [cells]);
  const activePos = active ?? todayPos;
  const activeCell = cells[activePos.week]?.[activePos.day];

  function focusCell(week: number, day: number) {
    const cell = cells[week]?.[day];
    if (!cell || cell.count < 0) return; // edges and future days don't move focus
    setActive({ week, day });
    gridRef.current
      ?.querySelector<HTMLButtonElement>(`[data-week="${week}"][data-day="${day}"]`)
      ?.focus();
  }

  /** Arrow keys follow the visual layout: columns are weeks, rows are weekdays. */
  function handleGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const { week, day } = activePos;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [week - 1, day],
      ArrowRight: [week + 1, day],
      ArrowUp: [week, day - 1],
      ArrowDown: [week, day + 1],
      Home: [0, day],
      End: [cells[cells.length - 1]?.[day]?.count === -1 ? cells.length - 2 : cells.length - 1, day],
    };
    const next = moves[event.key];
    if (!next) return;
    event.preventDefault();
    focusCell(next[0], next[1]);
  }

  const total = applications.length;
  const activeDays = byDay.size;
  const cellSize = 12;
  const cellGap = 3;

  return (
    <GlassCard className="overflow-hidden p-6">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Past year
          </p>
          <p className="mt-1 text-2xl font-medium tracking-tight">
            {activeDays}{" "}
            <span className="text-sm font-normal text-muted-foreground">active days</span>
            <span className="ml-3 text-sm font-normal text-muted-foreground">
              {total} applications
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {daysOff.length > 0 && (
            <span className="mr-3 inline-flex items-center gap-2">
              <span className={`size-3 rounded-sm ${DAY_OFF_CLASS}`} /> Day off
            </span>
          )}
          Less
          {INTENSITY_CLASSES.map((cls, index) => (
            <span key={index} className={`size-3 rounded-sm ${cls}`} />
          ))}
          More
        </div>
      </div>

      <Popover
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <div className="overflow-x-auto pb-2">
          <div className="relative inline-block min-w-full">
            <div
              aria-hidden
              className="relative h-4"
              style={{ width: cells.length * (cellSize + cellGap) - cellGap, marginLeft: WEEKDAY_GUTTER }}
            >
              {monthLabels.map((label) => (
                <span
                  key={label.weekIndex}
                  className="absolute top-0 text-xs leading-4 text-muted-foreground"
                  style={{ left: label.weekIndex * (cellSize + cellGap) }}
                >
                  {label.label}
                </span>
              ))}
            </div>

            <div className="flex">
              <div
                aria-hidden
                className="flex shrink-0 flex-col gap-[3px] text-xs text-muted-foreground"
                style={{ width: WEEKDAY_GUTTER }}
              >
                {/* Rows start on Monday (see `dayOffset`), so Mon is the first row. */}
                {["Mon", "", "Wed", "", "Fri", "", ""].map((label, index) => (
                  <span key={index} className="h-[12px] leading-[12px]">
                    {label}
                  </span>
                ))}
              </div>
              {/*
                * role="grid" needs rows in DOM order, but the layout is
                * week-columns. So the DOM is 7 weekday rows (display: contents)
                * and CSS grid places each cell into its week column.
                */}
              <div
                ref={gridRef}
                role="grid"
                aria-label="Applications per day, past year. Use arrow keys to move between days."
                onKeyDown={handleGridKeyDown}
                className="grid gap-[3px]"
                style={{ gridTemplateColumns: `repeat(${cells.length}, ${cellSize}px)` }}
              >
                {WEEKDAY_NAMES.map((weekdayName, dayIndex) => (
                  <div key={weekdayName} role="row" aria-label={weekdayName} className="contents">
                    {cells.map((col, weekIndex) => {
                      const cell = col[dayIndex]!;
                      if (cell.count < 0) {
                        return (
                          <span
                            key={weekIndex}
                            role="gridcell"
                            aria-hidden
                            className="size-3 rounded-sm bg-transparent"
                          />
                        );
                      }

                      const isSelected = selected?.key === cell.key;
                      const isActive =
                        activePos.week === weekIndex && activePos.day === dayIndex;
                      const cls =
                        cell.dayOff && cell.count === 0
                          ? DAY_OFF_CLASS
                          : INTENSITY_CLASSES[intensity(cell.count)];

                      return (
                        <span key={weekIndex} role="gridcell" className="flex">
                          <button
                            type="button"
                            data-week={weekIndex}
                            data-day={dayIndex}
                            tabIndex={isActive ? 0 : -1}
                            aria-label={dayLabel(cell)}
                            className={`size-3 rounded-sm transition-transform hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/60 ${cls} ${
                              cell.count > 0 ? "cursor-pointer" : "cursor-default"
                            } ${isSelected ? "ring-1 ring-foreground/40" : ""}`}
                            onFocus={() => setActive({ week: weekIndex, day: dayIndex })}
                            onClick={() => {
                              setActive({ week: weekIndex, day: dayIndex });
                              if (cell.count > 0) setSelected(cell);
                            }}
                          />
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/*
          * Names the focused or tapped day in text. On a phone the 12px cells
          * are hard to hit, so this confirms which day a tap landed on, and it
          * gives keyboard users a readout as they arrow across the grid.
          */}
        <p aria-live="polite" className="mt-2 min-h-5 text-xs text-muted-foreground">
          {activeCell && activeCell.count >= 0 ? dayLabel(activeCell) : null}
        </p>

        {selected && selected.count > 0 && (
          <>
            <PopoverAnchor asChild>
              <span className="pointer-events-none fixed left-1/2 top-1/2 size-0" />
            </PopoverAnchor>
            <PopoverContent className="w-72 p-4" align="center">
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
                {selected.date.toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </p>
              <p className="mt-1 text-lg font-medium">
                {selected.count} application{selected.count === 1 ? "" : "s"}
              </p>
              <ul className="mt-3 space-y-2">
                {selected.apps.slice(0, 5).map((app) => (
                  <li key={app.id} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium tracking-tight">{app.company}</p>
                      <p className="truncate text-xs text-muted-foreground">{app.role}</p>
                    </div>
                    <StatusPill status={app.status} />
                  </li>
                ))}
                {selected.apps.length > 5 && (
                  <li className="text-xs text-muted-foreground">
                    + {selected.apps.length - 5} more
                  </li>
                )}
              </ul>
            </PopoverContent>
          </>
        )}
      </Popover>
    </GlassCard>
  );
}

"use client";

import { motion, LayoutGroup } from "framer-motion";
import { cn } from "@/lib/utils";
import { SPRING } from "@/lib/motion";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  layoutId?: string;
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  layoutId = "segmented-active",
  className,
}: SegmentedControlProps<T>) {
  return (
    <LayoutGroup id={layoutId}>
      {/*
        A content control, so no navigation glass: a quiet track with a raised
        thumb, as on Apple platforms. The selected segment reads by elevation
        and weight, not by an inverted fill that competed with primary buttons.
      */}
      <div
        className={cn(
          "inline-flex rounded-full bg-foreground/[0.06] p-1 dark:bg-white/[0.07]",
          className,
        )}
      >
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              aria-pressed={active}
              className={cn(
                "relative inline-flex items-center justify-center rounded-full px-4 py-1.5 text-sm transition-colors duration-150",
                active ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              {active && (
                <motion.span
                  layoutId={`${layoutId}-thumb`}
                  className="absolute inset-0 rounded-full bg-background shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:bg-white/[0.14] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
                  transition={SPRING}
                />
              )}
              <span className="relative z-10">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

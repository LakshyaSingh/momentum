"use client";

import { Button } from "@/components/ui/button";
import { StepHeading } from "./step-heading";

const GOALS = [1, 2, 3, 5, 10];

export function GoalStep({
  firstName,
  goal,
  onGoal,
  onNext,
}: {
  firstName: string | null;
  goal: number;
  onGoal: (goal: number) => void;
  onNext: () => void;
}) {
  // A goal set in Settings before this keeps its place among the choices.
  const choices = GOALS.includes(goal) ? GOALS : [...GOALS.slice(0, 4), goal].sort((a, b) => a - b);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onNext();
      }}
    >
      <StepHeading eyebrow={firstName ? `Hi ${firstName}.` : "Hi there."}>
        How many applications a day feels doable?
      </StepHeading>
      <p className="mt-4 max-w-md text-balance text-base compact:mt-2 short:hidden leading-relaxed text-muted-foreground sm:text-lg">
        Small is fine. Showing up every day is what counts.
      </p>

      <fieldset className="mt-7 max-w-md compact:mt-5 short:mt-4">
        <legend className="sr-only">Applications a day</legend>
        <div className="grid grid-cols-5 gap-2">
          {choices.map((n) => (
            <label key={n} className="relative cursor-pointer select-none">
              <input
                type="radio"
                name="goal"
                value={n}
                checked={goal === n}
                onChange={() => onGoal(n)}
                aria-label={`${n} a day`}
                className="peer absolute inset-0 size-full cursor-pointer opacity-0"
              />
              <span className="flex h-14 items-center justify-center rounded-2xl border border-border bg-background/70 text-xl font-semibold tabular-nums tracking-tight transition-[transform,background-color,color,border-color] duration-200 ease-out active:scale-[0.97] peer-hover:border-foreground/30 peer-checked:border-foreground peer-checked:bg-foreground peer-checked:text-background peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background sm:h-16 sm:text-2xl">
                {n}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <p aria-live="polite" className="mt-4 text-balance text-sm text-muted-foreground">
        That&rsquo;s {goal * 7} a week. You can change it any time in Settings.
      </p>

      <Button type="submit" size="lg" className="mt-7 compact:mt-4 short:mt-4">
        Set my goal
      </Button>
    </form>
  );
}

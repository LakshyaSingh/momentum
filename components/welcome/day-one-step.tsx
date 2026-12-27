"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StepHeading } from "./step-heading";

export type Outcome =
  | { kind: "saving"; company: string }
  | { kind: "logged"; role: string; company: string; today: boolean; streak: number }
  | { kind: "later"; company: string }
  | { kind: "nothing" };

const plural = (n: number) => `${n} more application${n === 1 ? "" : "s"}`;

function words(outcome: Outcome, goal: number): { title: string; body: string } {
  switch (outcome.kind) {
    case "saving":
      return { title: "Day one.", body: `Logging ${outcome.company}…` };
    case "logged":
      if (outcome.today) {
        return {
          title: "Day one.",
          body: `${outcome.role} at ${outcome.company} is logged, and today is filled in. ${
            goal === 1 ? "That’s your goal for the day, done." : `${plural(goal - 1)} and you’ve met today’s goal.`
          }`,
        };
      }
      return {
        title: "It’s on your calendar.",
        body: `${outcome.role} at ${outcome.company} is logged. ${
          outcome.streak > 0 ? "Apply to one today to keep the streak going." : "Your streak starts with the next one you send."
        }`,
      };
    case "later":
      return {
        title: "Saved for later.",
        body: `${outcome.company} is waiting under To apply. Your streak starts the day you send your first one.`,
      };
    case "nothing":
      return { title: "Today is still empty.", body: "Your streak starts with your first application." };
  }
}

/** The blocks become the calendar, and today's rises once the save is confirmed. */
export function DayOneStep({ outcome, goal, onLeave }: { outcome: Outcome; goal: number; onLeave: () => void }) {
  const { title, body } = words(outcome, goal);
  const saving = outcome.kind === "saving";
  return (
    <div className="flex flex-col items-center text-center">
      <StepHeading>{title}</StepHeading>
      <p role="status" className="mt-4 max-w-lg text-balance text-base leading-relaxed text-muted-foreground sm:text-lg">
        {body}
      </p>
      <div className={saving ? "invisible" : "welcome-rise"}>
        <Button asChild size="lg" className="mt-7">
          <Link href="/dashboard" onClick={onLeave}>Go to Home</Link>
        </Button>
        <p className="mt-3 text-balance text-sm short:hidden text-muted-foreground">
          Also here when you need it:{" "}
          <Link href="/import" onClick={onLeave} className={INLINE_LINK}>import a spreadsheet</Link> or{" "}
          <Link href="/settings#assistant" onClick={onLeave} className={INLINE_LINK}>connect an AI assistant</Link>.
        </p>
      </div>
    </div>
  );
}

const INLINE_LINK =
  "rounded text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

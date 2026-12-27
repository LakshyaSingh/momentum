"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { createApplication } from "@/app/actions/applications";
import { createQueuedJob } from "@/app/actions/queued-jobs";
import { finishWelcome, setDailyGoal } from "@/app/actions/welcome";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { stageBus } from "@/components/landing/stage/bus";
import { DURATION_STANDARD, EASE_OUT } from "@/lib/motion";
import { cn, isoDateKey } from "@/lib/utils";
import type { ApplicationInput, QueuedJobInput } from "@/lib/validators";
import { DayOneStep, type Outcome } from "./day-one-step";
import { emptyDraft, FirstJobStep, type JobDraft } from "./first-job-step";
import { GoalStep } from "./goal-step";
import { WELCOME_SCENES, WelcomeStage } from "./welcome-stage";

const UNREACHABLE = { ok: false as const, error: "Could not reach the server." };
const STEP_NAMES = ["Daily goal", "First application", "Day one"];

/**
 * The first run: choose a goal, log one real application, see today filled in.
 *
 * It is the app's own loop done once rather than a tour of it. Nothing is asked
 * that the app does not use, and every step can be skipped.
 */
export function WelcomeFlow({
  firstName,
  initialGoal,
  cookie,
}: {
  firstName: string | null;
  initialGoal: number;
  /** Written in the browser at once, so Home never races the server's copy. */
  cookie: string;
}) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState(initialGoal);
  const [draft, setDraft] = useState<JobDraft>(emptyDraft);
  const [outcome, setOutcome] = useState<Outcome>({ kind: "nothing" });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    stageBus.goal = initialGoal;
  }, [initialGoal]);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step, draft.phase]);

  // The step stays clickable while it fades out; one save at a time.
  const saving = useRef(false);

  const remember = useCallback(() => {
    document.cookie = cookie;
    // Safari drops cookies set by a script after a week; the server's lasts.
    return finishWelcome().catch(() => {});
  }, [cookie]);

  const chooseGoal = (next: number) => {
    setGoal(next);
    stageBus.goal = next;
    stageBus.pulse += 1;
  };

  const finish = (result: Outcome) => {
    setOutcome(result);
    setStep(2);
    void remember();
  };

  /** The blocks take off at once; today's only rises when the server says yes. */
  async function applied(values: ApplicationInput) {
    if (saving.current) return;
    saving.current = true;
    setSaveError(null);
    setOutcome({ kind: "saving", company: values.company });
    setStep(2);
    const res = await createApplication(values).catch(() => UNREACHABLE);
    saving.current = false;
    if (!res.ok) {
      setSaveError(`That wasn’t saved. ${res.error}`);
      setStep(1);
      return;
    }
    const today = isoDateKey(values.applicationDate) === isoDateKey(new Date());
    stageBus.today = today;
    finish({ kind: "logged", role: values.role, company: values.company, today, streak: res.currentStreak });
  }

  async function later(values: QueuedJobInput) {
    if (saving.current) return;
    saving.current = true;
    setSaveError(null);
    const res = await createQueuedJob(values).catch(() => UNREACHABLE);
    saving.current = false;
    if (!res.ok) return setSaveError(`That wasn’t saved. ${res.error}`);
    finish({ kind: "later", company: res.job.company ?? "That job" });
  }

  async function skip() {
    setLeaving(true);
    await remember();
    router.push("/dashboard");
  }

  return (
    <>
      <WelcomeStage step={step} />

      <header className="landing-header fixed inset-x-0 top-0 z-30">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between px-6 sm:px-10">
          <div className="flex items-center gap-3 text-[15px] font-semibold tracking-tight">
            Momentum
            <span
              role="img"
              aria-label={`Step ${step + 1} of ${STEP_NAMES.length}: ${STEP_NAMES[step]}`}
              className="flex gap-[3px]"
            >
              {WELCOME_SCENES.map((scene, i) => (
                <span
                  key={scene}
                  className={cn(
                    "size-2 rounded-[2px] bg-foreground transition-opacity duration-500",
                    i <= step ? "opacity-100" : "opacity-20",
                  )}
                />
              ))}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            {step < 2 && (
              <Button variant="ghost" size="sm" className="h-10 text-sm" disabled={leaving} onClick={() => void skip()}>
                Skip
              </Button>
            )}
          </div>
        </div>
      </header>

      <main
        className={cn(
          "relative z-10 mx-auto flex min-h-svh max-w-[1400px] flex-col px-6 pb-8 sm:px-10",
          step === 2
            ? "pt-[max(6rem,13svh)] short:pt-16"
            : cn("wide:justify-center wide:pb-10 wide:pt-20 short:pb-6 short:pt-16", step === 0 ? "pt-[46svh] compact:pt-[31svh]" : "pt-[37svh] compact:pt-[30svh]"),
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step === 1 ? `job-${draft.phase === "reading" ? "link" : draft.phase}` : step}
            initial={{ opacity: 0, y: reduce ? 0 : 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduce ? 0 : -8, transition: { duration: 0.15 } }}
            transition={{ duration: DURATION_STANDARD, ease: EASE_OUT }}
            className={cn(step < 2 && "wide:max-w-[46%]")}
          >
            {step === 0 && (
              <GoalStep
                firstName={firstName}
                goal={goal}
                onGoal={chooseGoal}
                onNext={() => {
                  // Saved while the blocks fly; a failure leaves the default,
                  // which Home shows and Settings can change.
                  void setDailyGoal(goal).catch(() => {});
                  setStep(1);
                }}
              />
            )}
            {step === 1 && (
              <FirstJobStep
                draft={draft}
                onDraft={setDraft}
                error={saveError}
                onApplied={(values) => void applied(values)}
                onLater={(values) => void later(values)}
                onBack={() => setStep(0)}
                onNothing={() => finish({ kind: "nothing" })}
                onLeave={() => void remember()}
              />
            )}
            {step === 2 && <DayOneStep outcome={outcome} goal={goal} onLeave={() => void remember()} />}
          </motion.div>
        </AnimatePresence>
      </main>
    </>
  );
}

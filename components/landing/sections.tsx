"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { Check, Play, Plus, RotateCcw } from "lucide-react";
import { AnimatePresence, motion, useMotionValueEvent, useScroll, useTransform, type MotionValue } from "framer-motion";
import { Button } from "@/components/ui/button";
import { JOBS_QUOTES } from "@/content/jobs-quotes";
import { EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { Film } from "./film";
import { FUNNEL, RING_GOAL, stageBus } from "./stage/bus";
import { streakAt, type SceneName } from "./stage/layouts";
import { Heading, ReadAlong } from "./kinetic";

const SUB = "text-balance text-lg leading-relaxed text-muted-foreground sm:text-xl";

/** A tall section whose content stays pinned while its scene plays. */
function Pinned({
  scene,
  screens,
  children,
  label,
}: {
  scene: SceneName;
  /** Height in viewport heights. More height means a slower scene. */
  screens: number;
  children: (progress: MotionValue<number>) => ReactNode;
  label: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  // The text is held in place a little longer than its section, at both ends,
  // and fades there. If it scrolled in and out it would cross the blocks, which
  // stay put. The hold is plain CSS so it can't lag behind a phone's scrolling.
  const { scrollYProgress: arrival } = useScroll({ target: ref, offset: ["start 0.28", "start 0.03"] });
  const { scrollYProgress: exit } = useScroll({ target: ref, offset: ["end end", "end 0.82"] });
  const opacity = useTransform(() => Math.min(arrival.get(), 1 - exit.get()));
  const pointerEvents = useTransform(opacity, (o) => (o > 0.5 ? "auto" : "none"));
  return (
    <section
      ref={ref}
      data-scene={scene}
      aria-label={label}
      className="pointer-events-none relative"
      style={{ height: `${screens * 100}svh` }}
    >
      <div className="absolute inset-x-0 -bottom-[20svh] -top-[30svh]">
        <motion.div data-stage-pin style={{ opacity, pointerEvents }} className="sticky top-0 h-svh overflow-hidden">
          {children(scrollYProgress)}
        </motion.div>
      </div>
    </section>
  );
}

/** Re-renders only when the derived value actually changes. */
function useStep<T extends string | number>(progress: MotionValue<number>, map: (v: number) => T) {
  const [value, setValue] = useState(() => map(0));
  useMotionValueEvent(progress, "change", (v) => setValue(map(v)));
  return value;
}

/* ---------- Paste a link ---------- */

const JOB_URL = "job-boards.greenhouse.io/halden/4821";
/** `at` matches the moment the reader passes that line in the 3D posting. */
const FIELDS = [
  { label: "Role", value: "Product Designer", at: 0.23 },
  { label: "Company", value: "Halden Robotics", at: 0.27 },
  { label: "Location", value: "Oslo, or remote", at: 0.31 },
  { label: "Salary range", value: "€72,000 to €88,000", at: 0.62 },
];

function PasteScene({ progress }: { progress: MotionValue<number> }) {
  const typed = useStep(progress, (v) => Math.round(Math.min(1, v / 0.15) * JOB_URL.length));
  const filled = useStep(progress, (v) => FIELDS.filter((f) => v >= f.at).length);
  const saved = useStep(progress, (v) => (v > 0.8 ? 1 : 0));

  return (
    <div className="mx-auto flex h-full max-w-[1400px] flex-col justify-between px-6 pb-6 pt-24 sm:px-10 wide:justify-center wide:gap-10 wide:pb-0 short:gap-4 short:pt-12">
      <div data-stage-clear="tall" className="pb-4 wide:max-w-[46%] wide:pb-0">
        <Heading>Paste a link. Skip the typing.</Heading>
        <p className={cn(SUB, "mt-4 max-w-md hidden wide:block short:hidden")}>
          Momentum reads the posting and pulls out the role, company, location and pay.
        </p>
      </div>

      <div data-stage-floor aria-hidden className="w-full rounded-2xl border border-border bg-background/80 p-4 backdrop-blur-md max-[339px]:p-3 sm:p-5 wide:max-w-[440px] short:max-w-[46%]">
        <div className="flex h-11 items-center rounded-xl border border-border bg-foreground/[0.03] px-3.5 text-[15px] max-[374px]:px-2.5 max-[374px]:text-sm max-[339px]:text-[13px]">
          <span className="truncate">{JOB_URL.slice(0, typed)}</span>
          {typed < JOB_URL.length && <span className="ml-px h-5 w-px shrink-0 bg-foreground" />}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 max-[374px]:gap-x-2">
          {FIELDS.map((field, i) => (
            <div key={field.label} className="min-w-0">
              <p className="text-xs text-muted-foreground">{field.label}</p>
              <p
                className="mt-1 truncate text-[15px] max-[374px]:text-sm max-[339px]:text-[13px] font-medium tracking-tight transition-[clip-path,opacity] duration-500 ease-out"
                style={{ clipPath: i < filled ? "inset(0 0 0 0)" : "inset(0 100% 0 0)", opacity: i < filled ? 1 : 0 }}
              >
                {field.value}
              </p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex justify-end short:hidden">
          <span
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors duration-300",
              saved ? "bg-foreground text-background" : "bg-foreground/10 text-muted-foreground",
            )}
          >
            {saved ? <Check className="size-4" /> : null}
            {saved ? "Logged" : "Add application"}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ---------- Daily goal ---------- */

function GoalScene({ progress }: { progress: MotionValue<number> }) {
  const [clicks, setClicks] = useState(0);
  const [quote, setQuote] = useState(0);
  const scrolled = useStep(progress, (v) => Math.min(3, Math.floor(Math.max(0, v - 0.08) / 0.17)));
  const count = Math.min(RING_GOAL, scrolled + clicks);
  const done = count === RING_GOAL;
  useEffect(() => {
    stageBus.ring = count;
  }, [count]);

  function log() {
    if (done) {
      setClicks(0);
      setQuote((q) => q + 1);
      return;
    }
    setClicks((c) => c + 1);
    stageBus.pulse += 1;
  }

  const shown = SHORT_QUOTES[quote % SHORT_QUOTES.length]!;

  return (
    <>
      <div
        aria-live="polite"
        className="pointer-events-none absolute left-1/2 top-[var(--stage-y,31%)] -translate-x-1/2 -translate-y-1/2 text-center wide:left-[27.5%] wide:top-[var(--stage-y,53%)]"
      >
        <p className="landing-heading tabular-nums">
          {count}
          <span className="text-muted-foreground">/{RING_GOAL}</span>
        </p>
        <p className="mt-1 text-sm text-muted-foreground">{done ? "Goal reached" : "applied today"}</p>
      </div>

      <div className="mx-auto flex h-full max-w-[1400px] flex-col justify-end px-6 pb-10 sm:px-10 wide:justify-center wide:pb-0">
        <div data-stage-floor className="wide:ml-auto wide:w-[42%]">
          {/* The quote takes the words' place, so the ring and button never move. */}
          <div className="grid items-end [&>*]:[grid-area:1/1]">
            <div className={cn("transition-opacity duration-300", done && "opacity-0")}>
              <Heading low>Pick a number. Hit it today.</Heading>
              <p className={cn(SUB, "mt-4 max-w-md short:hidden")}>Set a daily goal and close the ring. Try it here.</p>
            </div>
            <AnimatePresence mode="wait">
              {done && (
                <motion.figure
                  key={shown.id}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.15 } }}
                  transition={{ duration: 0.6, delay: 0.2, ease: EASE_OUT }}
                  className="max-w-md"
                >
                  <blockquote className="text-balance text-xl font-medium leading-snug tracking-tight">
                    {`\u201c${shown.text}\u201d`}
                  </blockquote>
                  <figcaption className="mt-2 text-sm text-muted-foreground">
                    {shown.author}, {shown.source}
                  </figcaption>
                </motion.figure>
              )}
            </AnimatePresence>
          </div>
          <Button size="lg" className="mt-7 short:mt-4" onClick={log}>
            {done ? <RotateCcw /> : <Plus />}
            {done ? "Start again" : "Log an application"}
          </Button>
        </div>
      </div>
    </>
  );
}
/** The same quotes the app shows after you log one, kept to a single breath. */
const SHORT_QUOTES = JOBS_QUOTES.filter((q) => [6, 2, 3, 31].includes(q.id));

/* ---------- Streak ---------- */

const MILESTONES = [3, 7, 14, 30, 100];

function StreakScene({ progress }: { progress: MotionValue<number> }) {
  const days = useStep(progress, streakAt);
  return (
    <div className="mx-auto flex h-full max-w-[1400px] flex-col items-center px-6 pb-10 pt-24 text-center sm:px-10 short:pb-4 short:pt-[4.5rem]">
      <div data-stage-clear className="flex flex-col items-center pb-5">
        <Heading>Then come back tomorrow.</Heading>
        <p className={cn(SUB, "mt-4 max-w-xl short:hidden")}>
          Your streak counts every day you apply. Planned days off don&apos;t break it.
        </p>
      </div>
      <div className="mt-auto flex items-center gap-4 max-[359px]:gap-2.5 sm:gap-8">
        <span className="sr-only">Milestones at 3, 7, 14, 30 and 100 days</span>
        {MILESTONES.map((m) => (
          <span
            key={m}
            aria-hidden
            className={cn(
              "whitespace-nowrap text-sm font-medium tabular-nums max-[359px]:text-[13px] transition-colors duration-300 sm:text-base",
              days >= m ? "text-foreground" : "text-muted-foreground/50",
            )}
          >
            {m} days
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------- Funnel ---------- */

function FunnelScene() {
  return (
    <div className="mx-auto flex h-full max-w-[1400px] flex-col px-6 pt-24 sm:px-10 wide:justify-center wide:pt-0">
      <div data-stage-clear="tall" className="pb-5 wide:max-w-[34%] wide:pb-0">
        <Heading>See where it goes quiet.</Heading>
        <p className={cn(SUB, "mt-4 max-w-md")}>
          Every reply is saved with its date, so you can tell a resume problem from an interview problem.
        </p>
        <p className="mt-4 text-sm text-muted-foreground">Sample data</p>
        <ul className="sr-only">
          {FUNNEL.map((s) => (
            <li key={s.label}>{`${s.label}: ${s.count}`}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ---------- The app itself ---------- */

const SCREENS = [
  { name: "Home", text: "Today's goal, your streak and the week so far.", image: "dashboard" },
  { name: "Applications", text: "Every application, searched as you type.", image: "applications" },
  { name: "Analytics", text: "Your pace, your funnel and who replies.", image: "analytics" },
  { name: "Calendar", text: "A year of showing up, one dot per day.", image: "calendar" },
];

function AppScene({ progress }: { progress: MotionValue<number> }) {
  const index = useStep(progress, (v) => (v < 0.25 ? 0 : v < 0.5 ? 1 : v < 0.75 ? 2 : 3));
  const screen = SCREENS[index]!;
  return (
    <div className="mx-auto flex h-full max-w-[1400px] flex-col items-center px-6 pt-24 text-center sm:px-10 short:pt-12">
      <Heading className="short:sr-only">It all adds up to this.</Heading>
      <div data-stage-clear className="relative mt-3 h-14 w-full">
        <AnimatePresence initial={false} mode="wait">
          <motion.p
            key={screen.name}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="absolute inset-x-0 text-balance text-base text-muted-foreground sm:text-xl"
          >
            <span className="font-medium text-foreground">{screen.name}.</span> {screen.text}
          </motion.p>
        </AnimatePresence>
      </div>
      <Image
        src={`/landing/app/dark-${screen.image}.webp`}
        alt={`Momentum's ${screen.name} screen`}
        width={1440}
        height={900}
        loading="lazy"
        className="stage-fallback mt-4 w-full max-w-4xl rounded-2xl border border-border"
      />
    </div>
  );
}

/* ---------- Everything else ---------- */

function MoreScene() {
  const ref = useRef<HTMLElement>(null);
  // The app is still on stage as this section comes up, so the words wait.
  const { scrollYProgress: opacity } = useScroll({ target: ref, offset: ["start 0.3", "start 0.05"] });
  return (
    <section ref={ref} data-scene="field" aria-label="More features" className="relative">
      <motion.div style={{ opacity }} className="mx-auto max-w-5xl px-6 pb-[45svh] pt-[55svh] sm:px-10">
        <ReadAlong
          className="landing-statement"
          text="Save links now and apply later. Bring your old spreadsheet. Get a note when you've already applied. Keep the job description after the posting closes. Take a day off without losing your streak. Export everything, whenever you like."
        />
      </motion.div>
    </section>
  );
}

/* ---------- Assistant ---------- */

const CHAT = [
  { from: "you", text: "Just applied to the design role at Halden.", at: 0.06 },
  { from: "them", text: "Logged. That's four today, one to go.", at: 0.2, tool: "create_application" },
  { from: "you", text: "They want a call on Tuesday!", at: 0.4 },
  { from: "them", text: "Nice. I moved it to Recruiter screen.", at: 0.55, tool: "update_application_status" },
];

function AssistantScene({ progress }: { progress: MotionValue<number> }) {
  const shown = useStep(progress, (v) => CHAT.filter((m) => v >= m.at).length);
  useEffect(() => {
    stageBus.chat = shown >= 4 ? 2 : shown >= 2 ? 1 : 0;
  }, [shown]);
  return (
    <div className="mx-auto grid h-full max-w-[1400px] content-center gap-8 px-6 pt-14 max-[374px]:gap-5 sm:px-10 short:content-start short:pt-20 wide:grid-cols-2 wide:items-center wide:gap-16">
      <div>
        <Heading low>Or just tell Claude.</Heading>
        <p className={cn(SUB, "mt-4 max-w-md")}>
          Connect Claude, Cursor or any assistant that supports MCP, and it keeps your tracker up to date.
        </p>
      </div>
      <ol className="flex min-h-[21rem] w-full max-w-lg flex-col justify-end gap-3 max-[374px]:min-h-0 max-[374px]:gap-2 short:min-h-0 short:gap-2 wide:justify-self-end">
        {CHAT.map((m, i) => (
          <li
            key={m.text}
            className={cn(
              "max-w-[86%] rounded-2xl px-4 py-3 text-base leading-snug max-[374px]:py-2 max-[374px]:text-[15px] short:py-1.5 short:!text-sm transition-[opacity,transform] duration-500 ease-out sm:text-lg",
              m.from === "you"
                ? "self-end bg-foreground text-background"
                : "self-start border border-border bg-background/85 backdrop-blur-md",
              i < shown ? "translate-y-0 opacity-100" : "translate-y-5 opacity-0",
            )}
          >
            {m.tool && <span className="mb-1 block font-mono text-xs text-muted-foreground max-[339px]:hidden">{m.tool}</span>}
            {m.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ---------- Hero and close ---------- */

function Cta({ onFocusChange }: { onFocusChange?: (on: boolean) => void }) {
  return (
    <Button asChild size="lg" className="px-7 max-[399px]:px-5">
      <Link
        href="/sign-up"
        onPointerEnter={() => onFocusChange?.(true)}
        onPointerLeave={() => onFocusChange?.(false)}
        onFocus={() => onFocusChange?.(true)}
        onBlur={() => onFocusChange?.(false)}
      >
        Start your streak
      </Link>
    </Button>
  );
}

export function LandingSections() {
  const hero = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: hero, offset: ["start start", "end start"] });
  const heroOpacity = useTransform(scrollYProgress, [0.15, 0.55], [1, 0]);
  const heroY = useTransform(scrollYProgress, [0, 0.6], [0, -80]);
  const film = useRef<HTMLElement>(null);
  const last = useRef<HTMLElement>(null);
  // With a phone's bars hidden the page ends before this section reaches the top.
  const { scrollYProgress: lastOpacity } = useScroll({ target: last, offset: ["start 0.45", "start 0.22"] });
  const [playing, setPlaying] = useState(false);

  function watch() {
    setPlaying(true);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    film.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
  }

  return (
    <main className="relative z-10">
      <section ref={hero} data-scene="skyline" className="h-[125svh]">
        {/* Measured from outside the part that moves on scroll. */}
        <div data-stage-clear="tall" className="pb-7">
        <motion.div
          style={{ opacity: heroOpacity, y: heroY }}
          className="mx-auto max-w-[1400px] px-6 pt-24 sm:px-10 short:pt-16"
        >
          <h1 className="landing-title">
            <span className="hero-line"><span>Show up.</span></span>
            <span className="hero-line"><span style={{ animationDelay: "90ms" }}>It adds up.</span></span>
          </h1>
          <div className="hero-rise">
            <p className={cn(SUB, "mt-5 max-w-lg short:mt-3 short:max-w-[15rem] short:!text-sm")}>
              Momentum is a job application tracker built on one habit. Each block is a day. Apply, and it grows.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-1 max-[399px]:gap-x-1">
              <Cta />
              <Button variant="ghost" size="lg" className="px-5 max-[399px]:px-3 short:bg-background/85" onClick={watch}>
                <Play aria-hidden className="fill-current" />
                Watch the film
              </Button>
            </div>
          </div>
        </motion.div>
        </div>
      </section>

      <section
        ref={film}
        data-scene="field"
        aria-label="Film"
        className="flex min-h-svh items-center px-4 pb-10 pt-20 sm:px-10"
      >
        <Film playing={playing} onPlay={() => setPlaying(true)} />
      </section>

      <Pinned scene="page" screens={3.4} label="Fill in an application from a link">
        {(p) => <PasteScene progress={p} />}
      </Pinned>
      <Pinned scene="ring" screens={2.6} label="Daily goal">
        {(p) => <GoalScene progress={p} />}
      </Pinned>
      <Pinned scene="board" screens={3.4} label="Streak">
        {(p) => <StreakScene progress={p} />}
      </Pinned>
      <Pinned scene="funnel" screens={2.2} label="Funnel">
        {() => <FunnelScene />}
      </Pinned>
      <Pinned scene="app" screens={5} label="The app">
        {(p) => <AppScene progress={p} />}
      </Pinned>
      <MoreScene />
      <Pinned scene="field" screens={3} label="Assistants">
        {(p) => <AssistantScene progress={p} />}
      </Pinned>

      <section ref={last} data-scene="year" className="flex min-h-svh flex-col">
        <motion.div style={{ opacity: lastOpacity }} className="mx-auto w-full max-w-[1400px] px-6 pt-28 text-center sm:px-10 short:pt-16">
          <Heading className="landing-title">Today is still empty.</Heading>
          <p className={cn(SUB, "mx-auto mt-5 max-w-md")}>
            Momentum is free. Sign in with Google and log your first one.
          </p>
          <div className="mt-8">
            <Cta onFocusChange={(on) => (stageBus.today = on)} />
          </div>
        </motion.div>
        <footer className="mt-auto flex items-center justify-between px-6 pb-6 pt-[42svh] text-sm text-muted-foreground sm:px-10">
          <span>Momentum</span>
          <a
            href="https://github.com/LakshyaSingh/momentum"
            className="rounded-full py-2 transition-colors hover:text-foreground"
          >
            Source on GitHub
          </a>
        </footer>
      </section>
    </main>
  );
}

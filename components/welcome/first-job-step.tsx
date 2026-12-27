"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Loader2 } from "lucide-react";
import { ApplicationStatus } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { stageBus } from "@/components/landing/stage/bus";
import { asMessage, looksLikeHttpUrl } from "@/lib/job-link-client";
import { resolveCompanyDomainCandidates } from "@/lib/company-logo";
import type { ParsedJobFields } from "@/lib/job-link/types";
import type { ApplicationInput, QueuedJobInput } from "@/lib/validators";
import { cn, dateFromInputValue, isoDateKey } from "@/lib/utils";
import { StepHeading } from "./step-heading";

/** The posting on the landing page, for someone with no link to hand. */
const SAMPLE = {
  link: "job-boards.greenhouse.io/halden/4821",
  fields: { role: "Product Designer", company: "Halden Robotics", location: "Oslo, or remote", salary: "€72,000 to €88,000" },
};

type Phase = "link" | "reading" | "details" | "sample";
export type JobDraft = {
  phase: Phase;
  link: string;
  role: string;
  company: string;
  location: string;
  date: string;
  /** Everything else the posting gave us, saved along with the visible fields. */
  extra: ParsedJobFields;
  note: string | null;
};

export const emptyDraft = (): JobDraft => ({
  phase: "link",
  link: "",
  role: "",
  company: "",
  location: "",
  date: isoDateKey(new Date()),
  extra: {},
  note: null,
});

/** People paste "www.example.com/jobs/1" too. */
function asUrl(value: string) {
  const text = value.trim();
  if (looksLikeHttpUrl(text)) return text;
  return /^[\w-]+(\.[\w-]+)+\/\S+$/.test(text) ? `https://${text}` : null;
}

export function FirstJobStep({
  draft,
  onDraft,
  error,
  onApplied,
  onLater,
  onBack,
  onNothing,
  onLeave,
}: {
  draft: JobDraft;
  onDraft: (draft: JobDraft) => void;
  error: string | null;
  onApplied: (values: ApplicationInput) => void;
  onLater: (values: QueuedJobInput) => void;
  onBack: () => void;
  onNothing: () => void;
  /** Going to Import instead. */
  onLeave: () => void;
}) {
  const [linkError, setLinkError] = useState<string | null>(null);
  const [missing, setMissing] = useState<{ role?: boolean; company?: boolean }>({});
  const linkRef = useRef<HTMLInputElement>(null);
  const roleRef = useRef<HTMLInputElement>(null);
  const companyRef = useRef<HTMLInputElement>(null);
  // Only the latest read may fill the form; "Type it in" also cancels it.
  const reading = useRef<AbortController | null>(null);
  const { phase } = draft;
  const wasRead = Boolean(draft.extra.role || draft.extra.company);
  const [finePointer] = useState(() => window.matchMedia("(hover: hover) and (pointer: fine)").matches);

  // The blocks read along: most of the page while waiting, the rest on arrival.
  useEffect(() => {
    stageBus.read = phase === "reading" ? 0.6 : wasRead ? 1 : 0;
  }, [phase, wasRead]);

  useEffect(() => () => reading.current?.abort(), []);

  // A phone keyboard would cover the step before anyone has read it.
  useEffect(() => {
    if (phase === "link" && finePointer) linkRef.current?.focus({ preventScroll: true });
  }, [phase, finePointer]);

  const read = useCallback(
    async (value: string) => {
      const url = asUrl(value);
      if (!url) {
        setLinkError("Paste the full link to the job posting.");
        linkRef.current?.focus();
        return;
      }
      setLinkError(null);
      reading.current?.abort();
      const request = new AbortController();
      reading.current = request;
      const base = { ...emptyDraft(), link: url };
      onDraft({ ...base, phase: "reading" });

      let fields: ParsedJobFields = {};
      let note: string | null = null;
      try {
        const response = await fetch("/api/jobs/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
          signal: request.signal,
        });
        const data = (await response.json().catch(() => ({}))) as {
          fields?: ParsedJobFields;
          warning?: unknown;
          listing?: unknown;
        };
        if (response.ok && data.fields) {
          fields = data.fields;
          note = asMessage(data.warning, "") || null;
        }
        if (data.listing === "closed") note = "This posting looks closed. You can still log it.";
        else if (!fields.role && !fields.company) note = "That page wouldn’t open for us. Add the role and company yourself.";
      } catch {
        if (request.signal.aborted) return;
        note = "That page wouldn’t open for us. Add the role and company yourself.";
      }
      if (request.signal.aborted) return;
      onDraft({
        ...base,
        phase: "details",
        role: fields.role ?? "",
        company: fields.company ?? "",
        location: fields.location ?? "",
        extra: fields,
        note,
      });
    },
    [onDraft],
  );

  // Paste works anywhere on the step, not only inside the field.
  useEffect(() => {
    if (phase !== "link") return;
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target !== linkRef.current && target.closest("input, textarea")) return;
      const text = event.clipboardData?.getData("text") ?? "";
      if (!asUrl(text)) return;
      event.preventDefault();
      void read(text);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [phase, read]);

  const restart = () => {
    reading.current?.abort();
    onDraft(emptyDraft());
  };

  const shared = () => ({
    company: draft.company.trim(),
    role: draft.role.trim(),
    location: draft.location.trim() || undefined,
    companyDomain: resolveCompanyDomainCandidates({
      company: draft.company.trim(),
      jobLink: draft.link || undefined,
      hiringOrgUrl: draft.extra.hiringOrgUrl,
    })[0],
    salary: draft.extra.salary,
    notes: draft.extra.notes,
    jobDescription: draft.extra.description,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const gaps = { role: !draft.role.trim(), company: !draft.company.trim() };
    setMissing(gaps);
    if (gaps.role) return roleRef.current?.focus();
    if (gaps.company) return companyRef.current?.focus();
    const isToday = !draft.date || draft.date === isoDateKey(new Date());
    onApplied({
      ...shared(),
      jobLink: draft.link || undefined,
      recruiter: draft.extra.recruiter,
      applicationDate: isToday ? new Date() : dateFromInputValue(draft.date),
      status: ApplicationStatus.APPLIED,
    });
  }

  if (phase === "link" || phase === "reading") {
    const busy = phase === "reading";
    return (
      <div>
        <StepHeading focus={!finePointer}>Now log your first one.</StepHeading>
        <p id="welcome-link-help" className="mt-4 max-w-md text-base leading-relaxed text-muted-foreground sm:text-lg">
          Paste the link to a job you&rsquo;ve applied to, or one you want. We&rsquo;ll read it and fill in the rest.
        </p>
        <form
          noValidate
          className="mt-7 max-w-md"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void read(draft.link);
          }}
        >
          <div className="relative">
            <Input
              ref={linkRef}
              type="url"
              inputMode="url"
              autoComplete="off"
              aria-label="Job link"
              aria-describedby={linkError ? "welcome-link-error" : "welcome-link-help"}
              aria-invalid={Boolean(linkError)}
              placeholder="https://…"
              value={draft.link}
              readOnly={busy}
              onChange={(event) => {
                setLinkError(null);
                onDraft({ ...draft, link: event.target.value });
              }}
              className="h-14 rounded-2xl bg-background/80 pl-4 pr-16 md:text-base"
            />
            <Button
              type="submit"
              size="icon"
              disabled={busy}
              aria-label="Read this link"
              className="absolute right-2 top-2 rounded-xl"
            >
              {busy ? <Loader2 className="animate-spin" /> : <ArrowRight />}
            </Button>
          </div>
          <p role="status" className={cn("mt-3 min-h-5 text-sm", linkError ? "text-danger" : "text-muted-foreground")} id="welcome-link-error">
            {linkError ?? (busy ? "Reading the posting…" : "")}
          </p>
        </form>

        <div className="-ml-3 mt-2 flex flex-wrap items-center">
          <TextButton onClick={() => {
            reading.current?.abort();
            onDraft({ ...draft, link: asUrl(draft.link) ?? "", phase: "details", note: null });
          }}>
            Type it in instead
          </TextButton>
          {!busy && (
            <TextButton onClick={() => onDraft({ ...emptyDraft(), ...SAMPLE.fields, link: SAMPLE.link, extra: SAMPLE.fields, phase: "sample" })}>
              Try a sample link
            </TextButton>
          )}
        </div>
        <div className="mt-1 max-w-md border-t border-border/60 pt-1">
          <div className="-ml-3 flex flex-wrap items-center">
          <TextButton onClick={onBack}>Back</TextButton>
          <Link href="/import" onClick={onLeave} className={TEXT_BUTTON}>
            Import a spreadsheet
          </Link>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "sample") {
    return (
      <div>
        <StepHeading>That&rsquo;s all it takes.</StepHeading>
        <p className="mt-3 max-w-md text-base leading-relaxed text-muted-foreground">
          This one is a sample, so nothing is saved. With a real link, you&rsquo;d just check it and press add.
        </p>
        <dl className="mt-6 grid max-w-md grid-cols-2 gap-x-4 gap-y-4 rounded-2xl border border-border bg-background/85 p-5 backdrop-blur-md">
          {(["role", "company", "location", "salary"] as const).map((key, i) => (
            <div key={key} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{key === "salary" ? "Salary range" : key[0]!.toUpperCase() + key.slice(1)}</dt>
              <dd className="welcome-fill mt-1 truncate text-[15px] font-medium tracking-tight" style={{ animationDelay: `${0.35 + i * 0.22}s` }}>
                {SAMPLE.fields[key]}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <Button size="lg" onClick={restart}>Use my own link</Button>
          <Button size="lg" variant="ghost" onClick={onNothing}>I&rsquo;ll add one later</Button>
        </div>
      </div>
    );
  }

  const field = (key: "role" | "company" | "location", i: number) => ({
    id: `welcome-${key}`,
    value: draft[key],
    autoComplete: "off",
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => onDraft({ ...draft, [key]: event.target.value }),
    className: cn("rounded-xl", draft.extra[key] && "welcome-fill"),
    style: { animationDelay: `${0.15 + i * 0.18}s` },
  });

  return (
    <form noValidate onSubmit={submit}>
      <StepHeading>{!wasRead ? "What did you apply to?" : draft.extra.role && draft.extra.company ? "Got it. Look right?" : "Got some of it."}</StepHeading>
      {draft.note && <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">{draft.note}</p>}

      <div className="mt-5 max-w-md rounded-2xl border border-border bg-background/85 p-4 backdrop-blur-md sm:p-5">
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <div className="col-span-2 space-y-1.5 sm:col-span-1">
            <Label htmlFor="welcome-role">Role</Label>
            <Input ref={roleRef} {...field("role", 0)} maxLength={160} aria-invalid={missing.role && !draft.role.trim()} aria-describedby="welcome-role-error" />
            {missing.role && !draft.role.trim() && <p id="welcome-role-error" className="text-xs text-danger">Add the role</p>}
          </div>
          <div className="col-span-2 space-y-1.5 sm:col-span-1">
            <Label htmlFor="welcome-company">Company</Label>
            <Input ref={companyRef} {...field("company", 1)} maxLength={120} aria-invalid={missing.company && !draft.company.trim()} aria-describedby="welcome-company-error" />
            {missing.company && !draft.company.trim() && <p id="welcome-company-error" className="text-xs text-danger">Add the company</p>}
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="welcome-location">Location</Label>
            <Input {...field("location", 2)} maxLength={120} />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="welcome-date">Date applied</Label>
            <Input
              id="welcome-date"
              type="date"
              max={isoDateKey(new Date())}
              value={draft.date}
              onChange={(event) => onDraft({ ...draft, date: event.target.value })}
            />
          </div>
        </div>
        {draft.extra.salary && (
          <p className="mt-4 truncate text-sm text-muted-foreground">
            Also saved: <span className="text-foreground">{draft.extra.salary}</span>
          </p>
        )}
      </div>

      {error && <p role="alert" className="mt-3 max-w-md text-sm text-danger">{error}</p>}

      <div className="mt-5 flex max-w-md flex-wrap items-center gap-2">
        <Button type="submit" size="lg">I applied to this</Button>
        {draft.link && (
          <Button
            type="button"
            size="lg"
            variant="outline"
            onClick={() => {
              const { company, role, ...rest } = shared();
              onLater({ ...rest, company: company || undefined, role: role || undefined, jobLink: draft.link });
            }}
          >
            Save for later
          </Button>
        )}
        <button type="button" onClick={restart} className={cn(TEXT_BUTTON, "-ml-1")}>
          {draft.link ? "Use another link" : "Use a link"}
        </button>
      </div>
    </form>
  );
}

const TEXT_BUTTON =
  "inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function TextButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={TEXT_BUTTON}>
      {children}
    </button>
  );
}

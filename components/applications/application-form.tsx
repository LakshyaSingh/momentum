"use client";

import { startTransition, useId, useRef, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useForm, Controller, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ApplicationStatus } from "@prisma/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AutocompleteInput } from "@/components/ui/autocomplete-input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ApplicationEditSchema,
  ApplicationSchema,
  type ApplicationInput,
  type ApplicationPatch,
} from "@/lib/validators";
import { STATUS_LABELS, STATUS_ORDER } from "@/components/applications/status-pill";
import { createApplication, updateApplication } from "@/app/actions/applications";
import { useMotivationStore, whenMotivationDismissed } from "@/stores/motivation-store";
import { pickMotivationSeed } from "@/lib/motivation-seed";
import { useApplicationFieldSuggestions } from "@/lib/hooks/use-application-field-suggestions";
import { JobLinkField } from "@/components/applications/job-link-field";
import type { ParsedJobFields } from "@/lib/job-link/types";
import { MatchNotice } from "@/components/applications/match-note";
import { useApplicationMatches } from "@/lib/hooks/use-application-matches";
import { cn, dateFromInputValue, isoDateKey } from "@/lib/utils";
import { normalizeCompanyDomain, resolveCompanyDomainCandidates } from "@/lib/company-logo";
import {
  clearApplicationsIndexWarmCache,
  warmApplicationsNavigation,
} from "@/lib/applications-index-client";
import {
  newPendingRow,
  rememberSettledRow,
  useAddPendingApplication,
} from "@/components/applications/optimistic-applications";

type CreateResult = Awaited<ReturnType<typeof createApplication>>;

type Mode =
  | { kind: "create"; defaults?: Partial<ApplicationInput> }
  | { kind: "edit"; id: string; defaults: Partial<ApplicationInput> };

export function ApplicationForm({
  id,
  mode,
  autoFocusJobLink = true,
  hideActionsOnPhone = false,
  onDone,
  onSaved,
  onCreated,
  onCreateFailed,
  initialError,
}: {
  /** Lets a submit button outside the form (the phone sheet header) submit it. */
  id?: string;
  mode: Mode;
  autoFocusJobLink?: boolean;
  /** The phone sheet shows Cancel and Save in its pinned header instead. */
  hideActionsOnPhone?: boolean;
  onDone?: () => void;
  /** Edit only — receives the validated values after a successful update. */
  onSaved?: (patch: ApplicationPatch) => void;
  /**
   * Create only — receives the new application id after a successful create.
   * Used by the queue to drop its row once the job has actually been applied to.
   */
  onCreated?: (id: string) => void;
  /**
   * Create only — the sheet has already closed by the time the server answers,
   * so a failure hands the values back to reopen it without losing the entry.
   */
  onCreateFailed?: (values: ApplicationInput, error: string) => void;
  /** Shown above the buttons when the sheet reopens after a failed create. */
  initialError?: string;
}) {
  const router = useRouter();
  // One submit at a time. A create keeps the sheet open under the banner, with
  // focus still in the form, so a second Enter there would log it twice. Every
  // path that ends a submit clears this, because a sheet reopened before its
  // exit animation finishes reuses this same form instance.
  const submitted = useRef(false);
  const [serverError, setServerError] = useState<string | null>(initialError ?? null);
  const trigger = useMotivationStore((s) => s.trigger);
  const queueMilestone = useMotivationStore((s) => s.queueMilestone);
  const dismissMotivation = useMotivationStore((s) => s.dismiss);
  const addPending = useAddPendingApplication();
  const { companies, roles, locations } = useApplicationFieldSuggestions();

  const defaultValues: Partial<ApplicationInput> =
    mode.kind === "edit"
      ? mode.defaults
      : {
          status: ApplicationStatus.APPLIED,
          applicationDate: new Date(),
          ...mode.defaults,
        };

  const {
    register,
    handleSubmit,
    control,
    setValue,
    getValues,
    watch,
    formState: { errors },
  } = useForm<ApplicationInput>({
    // zod 4 types a coerced date's input as `unknown`, so the resolver's input
    // type no longer matches the parsed shape the form works in. The fields
    // always hold parsed values here, so type the resolver by its output.
    // An edit parses with the update schema, where an emptied field means
    // "clear this" rather than "nothing entered".
    resolver: zodResolver(
      mode.kind === "edit" ? ApplicationEditSchema : ApplicationSchema,
    ) as Resolver<ApplicationInput>,
    defaultValues: {
      ...defaultValues,
      // RHF needs a string for date inputs
      applicationDate: defaultValues.applicationDate ?? new Date(),
    },
  });

  /*
   * Logging is the habit, so a create shows the five fields that define an
   * application and keeps the rest one level deeper. The disclosure opens by
   * itself when those fields already hold something: a pasted link filled
   * them, a failed create came back with them, or validation flagged one.
   */
  const isCreate = mode.kind === "create";
  const hasDetailDefaults = DETAIL_FIELDS.some((key) => {
    const value = defaultValues[key];
    return value !== undefined && value !== null && value !== "";
  });
  const [detailsOpen, setDetailsOpen] = useState(!isCreate || hasDetailDefaults);
  const detailError = Boolean(errors.notes || errors.jobDescription);
  const showDetails = detailsOpen || detailError;
  const followUpValue = watch("followUpDate");
  const detailsId = useId();
  const jobDescriptionId = useId();

  // Changing the status asks when it happened: news is often logged late.
  const today = isoDateKey(new Date());
  const [statusDate, setStatusDate] = useState(today);
  const statusMoved = !isCreate && watch("status") !== defaultValues.status;

  const appliedOn = watch("applicationDate");
  const [match] = useApplicationMatches(
    [
      {
        company: watch("company"),
        role: watch("role"),
        jobLink: watch("jobLink"),
        applicationDate:
          appliedOn && !Number.isNaN(new Date(appliedOn).getTime())
            ? isoDateKey(new Date(appliedOn))
            : undefined,
      },
    ],
    isCreate,
  );
  const [followUpShown, setFollowUpShown] = useState(Boolean(defaultValues.followUpDate));

  function onSubmit(values: ApplicationInput) {
    if (submitted.current) return;
    submitted.current = true;
    setServerError(null);

    if (mode.kind === "edit") {
      // The edit schema produced these, so emptied fields are null here.
      const patch = values as ApplicationPatch;
      saveEdit(
        statusMoved && statusDate && statusDate !== today ? { ...patch, statusDate } : patch,
        mode.id,
      );
      submitted.current = false;
      return;
    }

    saveCreate(values);
  }

  /**
   * Create in the order the moment should be felt: banner first, then the page.
   *
   * 1. The motivation banner opens on submit, over the still-open sheet. It needs
   *    nothing from the server — its seeds are random either way — so it no
   *    longer waits a round trip to appear. The save runs underneath it.
   * 2. Dismissing the banner (tap, Esc, or its 7s timeout) closes the sheet and
   *    reveals the page with the new row and the goal ring moving to the new
   *    count. Nothing on the page changes while the banner is up, so that
   *    movement is seen rather than missed behind it.
   * 3. A streak milestone is only known once the server answers; it is attached
   *    to the store when it arrives and plays after the banner closes.
   *
   * The page update is held back by this transition itself. It stays open until
   * after the dismissal, and React does not commit the server action's
   * revalidated page before the async action it belongs to settles. If the
   * server has already answered, the confirmed row lands as the sheet slides
   * away; if not, a pending row (`PendingApplicationsProvider`) stands in until
   * it does and then hands over in the same commit.
   *
   * No `router.refresh()`: the action's response already carries the page.
   *
   * A failure while the banner is up closes the banner and leaves the sheet
   * open with the error, rather than celebrating a save that did not happen.
   */
  function saveCreate(values: ApplicationInput) {
    const row = newPendingRow(values);
    const seed = pickMotivationSeed();
    trigger({ quoteSeed: seed.quoteId, milestone: null, streak: 0 });

    startTransition(async () => {
      let settled: CreateResult | null = null;
      const request = createApplication(values)
        .catch((): CreateResult => ({ ok: false, error: "Could not reach the server." }))
        .then((res) => {
          settled = res;
          if (!res.ok) dismissMotivation();
          else queueMilestone(res.milestone, res.currentStreak);
          return res;
        });

      await whenMotivationDismissed();

      const early = settled as CreateResult | null;
      if (early && !early.ok) {
        failCreate(values, early.error, { sheetOpen: true });
        return;
      }

      if (!early) startTransition(() => addPending(row));
      onDone?.();
      submitted.current = false;

      const res = await request;
      if (!res.ok) {
        failCreate(values, res.error, { sheetOpen: false });
        return;
      }

      rememberSettledRow(res.id, row.id);
      toast.success(`Logged ${values.company}`);
      clearApplicationsIndexWarmCache();
      onCreated?.(res.id);
      warmApplicationsNavigation(router, { forceIndex: true });
    });
  }

  function failCreate(values: ApplicationInput, error: string, { sheetOpen }: { sheetOpen: boolean }) {
    toast.error(`${values.company} wasn’t saved. ${error}`);
    submitted.current = false;
    // Shown inline when this instance is still (or again) on screen; a fresh
    // mount after a reopen gets the same message through `initialError`.
    setServerError(error);
    if (!sheetOpen) onCreateFailed?.(values, error);
  }

  /**
   * Optimistic save for an existing row: patch the list and start the sheet's
   * exit animation now, then write.
   *
   * An edit is a decision the user has already made — most often a single
   * status change — so holding the sheet open for the round trip makes the app
   * feel slower than it is, and closing only once the server answers reads as a
   * stall rather than as a save.
   *
   * Deliberately NOT inside `start()`. React keeps a transition pending until
   * its async body settles, so a close scheduled inside one does not commit
   * until the write returns — measured at ~2.5s against a dev server, which is
   * the exact delay this is meant to remove.
   *
   * The parent applies the same patch to its local row, so the new value is on
   * screen immediately and no success toast is needed. On failure we say so and
   * refresh, which puts the server's truth back into the row.
   */
  function saveEdit(values: ApplicationPatch, id: string) {
    onSaved?.(values);
    onDone?.();
    clearApplicationsIndexWarmCache();

    void (async () => {
      const res = await updateApplication({ id, ...values }).catch(() => ({
        ok: false as const,
        error: "Could not reach the server.",
      }));

      if (!res.ok) {
        toast.error(res.error);
        router.refresh();
        return;
      }

      router.refresh();
      warmApplicationsNavigation(router, { forceIndex: true });
    })();
  }

  function applyParsedFields(fields: ParsedJobFields) {
    const parsedFieldKeys = [
      "role",
      "company",
      "location",
      "salary",
      "recruiter",
      "notes",
    ] as const;

    for (const key of parsedFieldKeys) {
      const value = fields[key];
      if (!isCreate) {
        // An existing application keeps what the posting does not mention, and
        // keeps the user's own notes, recruiter and salary whatever it says.
        const personal = key === "salary" || key === "recruiter" || key === "notes";
        if (!value || (personal && getValues(key))) continue;
      }
      setValue(key, value ?? "", {
        shouldDirty: true,
        shouldValidate: key === "role" || key === "company",
      });
    }
    if (fields.description || isCreate) {
      setValue("jobDescription", fields.description ?? "", { shouldDirty: true });
    }
    if (fields.salary || fields.recruiter || fields.notes) {
      setDetailsOpen(true);
    }

    const companyDomain = resolveCompanyDomainCandidates({
      company: fields.company ?? getValues("company"),
      jobLink: getValues("jobLink"),
      hiringOrgUrl: fields.hiringOrgUrl,
    })[0];
    if (!isCreate && !companyDomain) return;
    setValue("companyDomain", companyDomain ?? "", {
      shouldDirty: true,
      shouldValidate: true,
    });
  }

  const jobLinkField = (
    <Field label="Job link" error={errors.jobLink?.message} className="sm:col-span-2">
      <Controller
        control={control}
        name="jobLink"
        render={({ field }) => (
          <JobLinkField
            autoFocus={isCreate && autoFocusJobLink}
            value={field.value ?? ""}
            onChange={field.onChange}
            onBlur={field.onBlur}
            onParsed={applyParsedFields}
          />
        )}
      />
    </Field>
  );
  const roleField = (
    <Field label="Role" error={errors.role?.message}>
      <Controller
        control={control}
        name="role"
        render={({ field }) => (
          <AutocompleteInput
            placeholder="Senior Software Engineer"
            value={field.value ?? ""}
            onChange={field.onChange}
            onBlur={field.onBlur}
            suggestions={roles}
          />
        )}
      />
    </Field>
  );
  const companyField = (
    <Field label="Company" error={errors.company?.message}>
      <Controller
        control={control}
        name="company"
        render={({ field }) => (
          <AutocompleteInput
            placeholder="Apple"
            value={field.value ?? ""}
            onChange={field.onChange}
            onBlur={field.onBlur}
            suggestions={companies}
          />
        )}
      />
    </Field>
  );
  const domainField = (
    <Field label="Company domain" error={errors.companyDomain?.message}>
      <Controller
        control={control}
        name="companyDomain"
        render={({ field }) => (
          <Input
            placeholder="company.com"
            value={field.value ?? ""}
            onChange={field.onChange}
            onBlur={() => {
              const normalized = normalizeCompanyDomain(field.value ?? "");
              if (normalized !== field.value) field.onChange(normalized);
              field.onBlur();
            }}
          />
        )}
      />
    </Field>
  );
  const locationField = (
    <Field label="Location" error={errors.location?.message}>
      <Controller
        control={control}
        name="location"
        render={({ field }) => (
          <AutocompleteInput
            placeholder="San Francisco, CA · Remote"
            value={field.value ?? ""}
            onChange={field.onChange}
            onBlur={field.onBlur}
            suggestions={locations}
          />
        )}
      />
    </Field>
  );
  const dateField = (
    <Field label="Date applied" error={errors.applicationDate?.message}>
      <Controller
        control={control}
        name="applicationDate"
        render={({ field }) => (
          <Input
            type="date"
            value={field.value ? isoDateKey(new Date(field.value)) : ""}
            onChange={(e) => field.onChange(dateFromInputValue(e.target.value))}
          />
        )}
      />
    </Field>
  );
  const statusField = (
    <Field label="Status" error={errors.status?.message}>
      <Controller
        control={control}
        name="status"
        render={({ field }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger>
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
        )}
      />
    </Field>
  );
  const statusDateField = statusMoved && (
    <Field label="When did that happen?">
      <Input
        type="date"
        aria-label="Date of the status change"
        max={today}
        value={statusDate}
        onChange={(e) => setStatusDate(e.target.value)}
      />
    </Field>
  );
  const salaryField = (
    <Field label="Salary range">
      <Input placeholder="$160k–$200k" {...register("salary")} />
    </Field>
  );
  const recruiterField = (
    <Field label="Recruiter">
      <Input placeholder="Alex Kim" {...register("recruiter")} />
    </Field>
  );
  const referralField = (
    <Field label="Referral">
      <Input placeholder="Internal referral, friend on team" {...register("referral")} />
    </Field>
  );
  // An empty native date input reads "mm/dd/yyyy"; offer the action instead.
  const followUpField = (
    <Field label="Follow-up date">
      {followUpShown || followUpValue ? (
        <Controller
          control={control}
          name="followUpDate"
          render={({ field }) => (
            <Input
              type="date"
              value={field.value ? isoDateKey(new Date(field.value)) : ""}
              onChange={(e) => field.onChange(e.target.value ? dateFromInputValue(e.target.value) : null)}
            />
          )}
        />
      ) : (
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full justify-start rounded-xl px-4 font-normal text-muted-foreground"
          onClick={() => setFollowUpShown(true)}
        >
          <Plus />
          Add follow-up date
        </Button>
      )}
    </Field>
  );
  const interviewField = (
    <Field label="Interview stage">
      <Input placeholder="Onsite · System design" {...register("interviewStage")} />
    </Field>
  );
  const offerField = (
    <Field label="Offer status">
      <Input placeholder="Pending decision" {...register("offerStatus")} />
    </Field>
  );
  const notesField = (
    <Field label="Notes" error={errors.notes?.message}>
      <Textarea rows={4} placeholder="What stood out? Who did you meet? Next step?" {...register("notes")} />
    </Field>
  );

  return (
    <form id={id} onSubmit={handleSubmit(onSubmit)} className="space-y-7">
      {isCreate ? (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {jobLinkField}
            {roleField}
            {companyField}
            {locationField}
            {domainField}
            {statusField}
            {dateField}
          </div>

          {match && <MatchNotice match={match} />}

          <div>
            <button
              type="button"
              aria-expanded={showDetails}
              aria-controls={detailsId}
              onClick={() => setDetailsOpen((open) => !open)}
              className="-mx-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <ChevronRight
                className={cn("size-4 transition-transform duration-200", showDetails && "rotate-90")}
              />
              More details
            </button>
            <div id={detailsId} hidden={!showDetails} className="mt-3 space-y-5">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                {salaryField}
                {recruiterField}
                {referralField}
                {followUpField}
                {interviewField}
                {offerField}
              </div>
              {notesField}
              <div className="space-y-1.5">
                <Label htmlFor={jobDescriptionId}>Job description</Label>
                <Textarea
                  id={jobDescriptionId}
                  rows={4}
                  placeholder="Filled from the link when the site shares it, or paste it here."
                  {...register("jobDescription")}
                />
                {errors.jobDescription?.message && (
                  <p className="text-xs text-danger">{errors.jobDescription.message}</p>
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <FormSection title="Role">
            {jobLinkField}
            {roleField}
            {companyField}
            {locationField}
            {domainField}
            {dateField}
            {salaryField}
          </FormSection>
          <FormSection title="Pipeline">
            {statusField}
            {statusDateField}
            {followUpField}
            {interviewField}
            {offerField}
          </FormSection>
          <FormSection title="People">
            {recruiterField}
            {referralField}
          </FormSection>
          <section className="space-y-3">
            <h3 className="section-label">Notes</h3>
            <Textarea
              aria-label="Notes"
              rows={4}
              placeholder="What stood out? Who did you meet? Next step?"
              {...register("notes")}
            />
            {errors.notes?.message && <p className="text-xs text-danger">{errors.notes.message}</p>}
          </section>
        </>
      )}

      {serverError && <p className="text-sm text-danger">{serverError}</p>}

      <div
        className={cn(
          "flex items-center justify-end gap-2",
          hideActionsOnPhone && "hidden sm:flex",
        )}
      >
        {onDone && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
        <Button type="submit">
          {isCreate ? "Add application" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

/** Fields that live behind "More details" on create. */
const DETAIL_FIELDS = [
  "salary",
  "recruiter",
  "referral",
  "followUpDate",
  "interviewStage",
  "offerStatus",
  "notes",
] as const satisfies readonly (keyof ApplicationInput)[];

function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="section-label">{title}</h3>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({
  label,
  error,
  className,
  children,
}: {
  label: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label>{label}</Label>
      {children}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

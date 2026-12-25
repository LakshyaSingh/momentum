"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { History } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ApplicationForm } from "./application-form";
import { useMediaQuery } from "@/lib/hooks/use-media-query";
import type { ApplicationInput, ApplicationPatch } from "@/lib/validators";

interface ApplicationSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode:
    | { kind: "create"; defaults?: Partial<ApplicationInput> }
    | { kind: "edit"; id: string; defaults: Partial<ApplicationInput> };
  onSaved?: (patch: ApplicationPatch) => void;
  onCreated?: (id: string) => void;
}

export function ApplicationSheet({
  open,
  onOpenChange,
  mode,
  onSaved,
  onCreated,
}: ApplicationSheetProps) {
  const isDesktop = useMediaQuery("(min-width: 640px)");
  const contentRef = useRef<HTMLDivElement>(null);
  const side = isDesktop ? "right" : "bottom";
  // A create closes the sheet before the server answers. If it then fails,
  // reopen with what was typed so the entry is not lost.
  const [failed, setFailed] = useState<{ values: ApplicationInput; error: string } | null>(null);
  const formMode =
    mode.kind === "create" && failed
      ? { kind: "create" as const, defaults: { ...mode.defaults, ...failed.values } }
      : mode;
  const formId = useId();
  const isCreate = mode.kind === "create";
  const handleOpenChange = (next: boolean) => {
    if (!next) setFailed(null);
    onOpenChange(next);
  };

  const title = isCreate ? "New application" : "Edit application";
  const description = isCreate ? "Log it now. Momentum compounds." : "Make it match reality.";

  /*
   * Phones get the iOS sheet header: Cancel, title, Save, pinned above the
   * form, so committing never means scrolling to the bottom of a long form.
   * Desktop keeps the title block and the buttons under the form.
   */
  const header = isDesktop ? (
    <SheetHeader>
      <SheetTitle>{title}</SheetTitle>
      <SheetDescription>{description}</SheetDescription>
    </SheetHeader>
  ) : (
    <SheetHeader className="space-y-0">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-3 h-11 justify-self-start px-3 text-sm"
          onClick={() => handleOpenChange(false)}
        >
          Cancel
        </Button>
        <SheetTitle className="text-base">{title}</SheetTitle>
        <Button type="submit" form={formId} size="sm" className="h-9 justify-self-end px-4 text-sm">
          {isCreate ? "Add" : "Save"}
        </Button>
      </div>
      <SheetDescription className="sr-only">{description}</SheetDescription>
    </SheetHeader>
  );

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        ref={contentRef}
        side={side}
        tabIndex={-1}
        header={header}
        showClose={isDesktop}
        onOpenAutoFocus={
          isDesktop
            ? undefined
            : (event) => {
                event.preventDefault();
                contentRef.current?.focus({ preventScroll: true });
              }
        }
        className={
          side === "bottom"
            ? "h-[calc(100dvh-1rem)] max-h-[92dvh] rounded-3xl"
            : undefined
        }
      >
        <div className="pt-2">
          {mode.kind === "edit" && (
            <Link
              href={`/applications/${mode.id}`}
              className="mb-5 inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground sm:min-h-0"
            >
              <History className="size-4" /> Timeline and job description
            </Link>
          )}
          <ApplicationForm
            id={formId}
            mode={formMode}
            autoFocusJobLink={isDesktop}
            hideActionsOnPhone
            onDone={() => handleOpenChange(false)}
            onSaved={onSaved}
            onCreated={(id) => {
              setFailed(null);
              onCreated?.(id);
            }}
            onCreateFailed={(values, error) => {
              setFailed({ values, error });
              onOpenChange(true);
            }}
            initialError={failed?.error}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}

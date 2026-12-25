"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  History,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import type { ApplicationStatus } from "@prisma/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ApplicationSheet } from "./application-sheet";
import { isPendingRow, rowKey } from "./optimistic-applications";
import { useRetained } from "@/lib/hooks/use-retained";
import { CompanyLogo } from "./company-logo";
import { FilterBar, type ApplicationFilters } from "./filter-bar";
import { StatusPill, STATUS_LABELS, STATUS_ORDER } from "./status-pill";
import { GlassCard } from "@/components/glass/glass-card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn, formatDate } from "@/lib/utils";
import { responseReceivedForStatus } from "@/lib/response-received";
import {
  deleteApplication,
  transitionStatus,
} from "@/app/actions/applications";
import {
  clearApplicationsIndexWarmCache,
  warmApplicationsNavigation,
} from "@/lib/applications-index-client";
import {
  applicationInputToRowPatch,
  applicationRowToFormDefaults,
} from "@/lib/application-row-form";

export interface ApplicationRow {
  id: string;
  company: string;
  companyDomain: string | null;
  role: string;
  location: string | null;
  jobLink: string | null;
  applicationDate: string; // ISO
  status: ApplicationStatus;
  salary: string | null;
  recruiter: string | null;
  referral: string | null;
  notes: string | null;
  followUpDate: string | null;
  responseReceived: boolean;
  interviewStage: string | null;
  offerStatus: string | null;
}

type SortKey = "applicationDate" | "company" | "role" | "status";

/** Sort choices for the phone list, which has no column headers to click. */
const MOBILE_SORT_OPTIONS: { value: `${SortKey}:${"asc" | "desc"}`; label: string }[] = [
  { value: "applicationDate:desc", label: "Newest first" },
  { value: "applicationDate:asc", label: "Oldest first" },
  { value: "company:asc", label: "Company A–Z" },
  { value: "company:desc", label: "Company Z–A" },
  { value: "role:asc", label: "Role A–Z" },
  { value: "role:desc", label: "Role Z–A" },
  { value: "status:asc", label: "Status, earliest stage" },
  { value: "status:desc", label: "Status, latest stage" },
];

type DataTableProps = {
  rows: ApplicationRow[];
  total: number;
  filteredTotal: number;
  filters: ApplicationFilters;
  sort: { key: SortKey; dir: "asc" | "desc" };
  onFiltersChange: (next: ApplicationFilters) => void;
  onSortChange: (next: { key: SortKey; dir: "asc" | "desc" }) => void;
  onRowUpdated?: (id: string, patch: Partial<ApplicationRow>) => void;
  onRowDeleted?: (id: string) => void;
};

export function DataTable({
  rows,
  total,
  filteredTotal,
  filters,
  sort,
  onFiltersChange,
  onSortChange,
  onRowUpdated,
  onRowDeleted,
}: DataTableProps) {
  const [editing, setEditing] = useState<ApplicationRow | null>(null);
  // Retained so the sheet can finish its slide-out instead of being unmounted
  // the moment `editing` clears. See useRetained.
  const sheetRow = useRetained(editing);

  /** Shared by table rows and phone list rows: both open the edit sheet. */
  function rowInteraction(row: ApplicationRow) {
    return {
      onClick: () => setEditing(row),
      // Rows open the edit sheet, so they must be reachable and operable from
      // the keyboard as well as by pointer.
      tabIndex: isPendingRow(row) ? -1 : 0,
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setEditing(row);
        }
      },
    };
  }

  function toggleSort(key: SortKey) {
    onSortChange(
      sort.key === key
        ? { key, dir: sort.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" },
    );
  }

  return (
    <div className="space-y-4">
      <FilterBar
        filters={filters}
        onChange={onFiltersChange}
        total={total}
        showing={filteredTotal}
      />

      {/*
        * Phones get a list, not the table. Five columns at 375px forced a
        * sideways scroll that clipped Status and wrapped roles onto three
        * lines. Same rows, same edit sheet, same actions menu; sorting moves
        * from the column headers into this menu.
        */}
      <div className="flex items-center justify-end gap-2 md:hidden">
        <span id="mobile-sort-label" className="text-xs text-muted-foreground">
          Sort
        </span>
        <Select
          value={`${sort.key}:${sort.dir}`}
          onValueChange={(value) => {
            const [key, dir] = value.split(":") as [SortKey, "asc" | "desc"];
            onSortChange({ key, dir });
          }}
        >
          <SelectTrigger aria-labelledby="mobile-sort-label" className="h-11 w-auto min-w-[11rem]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MOBILE_SORT_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <GlassCard className="overflow-hidden p-0 md:hidden">
        {rows.length === 0 ? (
          <p className="px-4 py-16 text-center text-sm text-muted-foreground">
            No applications match your filters.
          </p>
        ) : (
          <ul className="divide-y divide-border/30">
            {rows.map((row) => (
              <li
                key={rowKey(row)}
                className={cn(
                  "flex min-h-[68px] cursor-pointer touch-manipulation items-center gap-3 py-2.5 pl-4 pr-1 transition-colors focus-visible:bg-background/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 active:bg-background/70",
                  isPendingRow(row) && "pointer-events-none",
                )}
                {...rowInteraction(row)}
              >
                <CompanyLogo
                  company={row.company}
                  jobLink={row.jobLink}
                  companyDomain={row.companyDomain}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{row.company}</p>
                  <p className="truncate text-sm text-muted-foreground">{row.role}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <StatusPill status={row.status} />
                  <span className="text-xs text-muted-foreground">
                    {formatDate(row.applicationDate)}
                  </span>
                </div>
                <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                  <RowActions
                    row={row}
                    onEdit={() => setEditing(row)}
                    onRowUpdated={onRowUpdated}
                    onRowDeleted={onRowDeleted}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </GlassCard>

      <GlassCard className="hidden overflow-hidden p-0 md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border/50 text-xs text-muted-foreground">
                <Th onClick={() => toggleSort("company")} sorted={sort.key === "company" ? sort.dir : null}>
                  Company
                </Th>
                <Th onClick={() => toggleSort("role")} sorted={sort.key === "role" ? sort.dir : null}>
                  Role
                </Th>
                <Th onClick={() => toggleSort("status")} sorted={sort.key === "status" ? sort.dir : null}>
                  Status
                </Th>
                <Th
                  onClick={() => toggleSort("applicationDate")}
                  sorted={sort.key === "applicationDate" ? sort.dir : null}
                >
                  Applied
                </Th>
                <th className="px-4 py-3 text-left font-medium">Location</th>
                <th className="w-10 px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className={cn(
                    "group cursor-pointer touch-manipulation border-b border-border/30 transition-colors hover:bg-background/40 focus-visible:bg-background/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 active:bg-background/70",
                    // Still being saved: shown, but there is no id to edit yet.
                    isPendingRow(row) && "pointer-events-none",
                  )}
                  {...rowInteraction(row)}
                >
                    <td className="px-4 py-3 font-medium">
                      <div className="flex items-center gap-2.5">
                        <CompanyLogo
                          company={row.company}
                          jobLink={row.jobLink}
                          companyDomain={row.companyDomain}
                          size="xs"
                        />
                        <span>{row.company}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-foreground/80">
                      <div className="flex items-center gap-2">
                        {row.role}
                        {row.jobLink && (
                          <a
                            href={row.jobLink}
                            onClick={(e) => e.stopPropagation()}
                            target="_blank"
                            rel="noreferrer"
                            // Visible on row hover, on keyboard focus, and
                            // always on touch screens (which have no hover).
                            // The padding gives a 22px hit area around the icon.
                            className="-m-1 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                            aria-label={`Open job posting for ${row.company}`}
                          >
                            <ExternalLink className="size-3.5" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={row.status} />
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatDate(row.applicationDate)}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{row.location ?? "-"}</td>
                    <td className="px-2 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <RowActions
                        row={row}
                        onEdit={() => setEditing(row)}
                        onRowUpdated={onRowUpdated}
                        onRowDeleted={onRowDeleted}
                      />
                    </td>
                  </tr>
                ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-muted-foreground">
                    No applications match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {sheetRow && (
        <ApplicationSheet
          open={!!editing}
          onOpenChange={(open) => !open && setEditing(null)}
          mode={{
            kind: "edit",
            id: sheetRow.id,
            defaults: applicationRowToFormDefaults(sheetRow),
          }}
          onSaved={(values) =>
            onRowUpdated?.(sheetRow.id, applicationInputToRowPatch(values))
          }
        />
      )}
    </div>
  );
}

function Th({
  children,
  onClick,
  sorted,
}: {
  children: React.ReactNode;
  onClick: () => void;
  sorted: "asc" | "desc" | null;
}) {
  return (
    <th className="px-4 py-3 text-left font-medium">
      <button
        type="button"
        onClick={onClick}
        className={cn(
          // Negative margin keeps the row height while the padding gives a
          // 24px-tall click target.
          "-my-1 inline-flex items-center gap-1.5 rounded py-1 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
          sorted ? "text-foreground" : "",
        )}
      >
        {children}
        {sorted === "asc" ? (
          <ChevronUp className="size-3.5" />
        ) : sorted === "desc" ? (
          <ChevronDown className="size-3.5" />
        ) : (
          <ArrowUpDown className="size-3.5 opacity-50" />
        )}
      </button>
    </th>
  );
}

function RowActions({
  row,
  onEdit,
  onRowUpdated,
  onRowDeleted,
}: {
  row: ApplicationRow;
  onEdit: () => void;
  onRowUpdated?: (id: string, patch: Partial<ApplicationRow>) => void;
  onRowDeleted?: (id: string) => void;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-11 md:size-8"
          aria-label={`Actions for ${row.company}`}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[12rem]" liquidGlass>
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil className="mr-2 size-4" /> Edit
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={`/applications/${row.id}`}>
            <History className="mr-2 size-4" /> Timeline & description
          </Link>
        </DropdownMenuItem>
        {row.jobLink && (
          <DropdownMenuItem asChild>
            <a href={row.jobLink} target="_blank" rel="noreferrer">
              <ExternalLink className="mr-2 size-4" /> Open job posting
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        {STATUS_ORDER.filter((s) => s !== row.status).map((s) => (
          <DropdownMenuItem
            key={s}
            onSelect={async () => {
              onRowUpdated?.(row.id, {
                status: s,
                responseReceived: responseReceivedForStatus(s),
              });
              const res = await transitionStatus(row.id, s);
              if (res.ok) {
                clearApplicationsIndexWarmCache();
                warmApplicationsNavigation(undefined, { forceIndex: true });
                toast.success(`Moved to ${STATUS_LABELS[s]}`);
              } else {
                onRowUpdated?.(row.id, {
                  status: row.status,
                  responseReceived: row.responseReceived,
                });
                toast.error(res.error ?? "Could not update status");
              }
            }}
          >
            <span className="mr-2 inline-block size-2 rounded-full" style={{ background: `hsl(var(--status-${tokenForStatus(s)}))` }} />
            {STATUS_LABELS[s]}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-danger focus:text-danger"
          onSelect={() => setConfirmingDelete(true)}
        >
          <Trash2 className="mr-2 size-4" /> Delete…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <ConfirmDialog
      open={confirmingDelete}
      onOpenChange={setConfirmingDelete}
      title={`Delete ${row.company}?`}
      description={`${row.role} and its status history will be permanently removed. This can’t be undone.`}
      confirmLabel="Delete application"
      pendingLabel="Deleting…"
      pending={deleting}
      onConfirm={async () => {
        setDeleting(true);
        const res = await deleteApplication(row.id);
        setDeleting(false);
        setConfirmingDelete(false);
        if (res.ok) {
          clearApplicationsIndexWarmCache();
          warmApplicationsNavigation(undefined, { forceIndex: true });
          onRowDeleted?.(row.id);
          toast.success(`Deleted ${row.company}`);
        } else {
          toast.error("Couldn’t delete the application. Try again.");
        }
      }}
    />
    </>
  );
}

function tokenForStatus(s: ApplicationStatus) {
  switch (s) {
    case "APPLIED": return "applied";
    case "OA": return "oa";
    case "RECRUITER_SCREEN": return "screen";
    case "INTERVIEW": return "interview";
    case "FINAL_ROUND": return "final";
    case "OFFER": return "offer";
    case "REJECTED": return "rejected";
    case "GHOSTED": return "ghosted";
    case "WITHDRAWN": return "withdrawn";
  }
}

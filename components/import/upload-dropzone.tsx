"use client";

import { useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { FileSpreadsheet, UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";

interface UploadDropzoneProps {
  onFile: (file: File) => void;
  className?: string;
}

export function UploadDropzone({ onFile, className }: UploadDropzoneProps) {
  const onDrop = useCallback(
    (accepted: File[]) => {
      if (accepted[0]) onFile(accepted[0]);
    },
    [onFile],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    multiple: false,
    accept: {
      "text/csv": [".csv"],
      "application/vnd.ms-excel": [".xls"],
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
    },
  });

  return (
    <div className={className}>
      <div
        {...getRootProps()}
        className={cn(
          "glass-panel grain relative cursor-pointer overflow-hidden px-8 py-12 text-center transition-[transform,border-color,background-color] duration-200 hover:scale-[1.005] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 active:scale-[0.995]",
          isDragActive && "ring-2 ring-foreground/30",
        )}
      >
        <input {...getInputProps({ "aria-label": "Choose a spreadsheet to import" })} />
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-foreground/5 ring-1 ring-foreground/10">
          <UploadCloud className="size-7 text-foreground" />
        </div>
        <p className="mt-5 text-base font-medium tracking-tight">
          {isDragActive ? "Drop it here" : "Drop your spreadsheet"}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          .xlsx · .xls · .csv, or click to browse
        </p>
        <div className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-foreground/[0.04] px-3 py-1 text-xs text-muted-foreground">
          <FileSpreadsheet className="size-3" /> Numbers · Excel · Sheets
        </div>
      </div>
    </div>
  );
}

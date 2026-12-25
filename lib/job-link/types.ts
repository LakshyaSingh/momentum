import type { Listing } from "@/lib/job-link/listing";

export type ParsedJobFields = {
  company?: string;
  role?: string;
  location?: string;
  salary?: string;
  recruiter?: string;
  notes?: string;
  hiringOrgUrl?: string;
  /** The posting as plain text, only when the source marks it as the description. */
  description?: string;
};

export type ParseJobSource =
  | "json-ld"
  | "rippling"
  | "microdata"
  | "dom"
  | "embedded-json"
  | "linkedin"
  | "open-graph"
  | "meta"
  | "title"
  | "url"
  | "text";

export type ParseJobSuccess = {
  ok: true;
  fields: ParsedJobFields;
  source: ParseJobSource;
  warning?: string;
  /** Missing when the page could not be read well enough to tell. */
  listing?: Listing;
};

export type ParseJobFailure = {
  ok: false;
  error: string;
  listing?: Listing;
};

export type ParseJobResult = ParseJobSuccess | ParseJobFailure;

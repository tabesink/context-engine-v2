import type { DocumentTableRow } from "@/lib/api/documents";

export type DocumentLibraryStatus = "ready" | "processing" | "queued" | "failed" | "canceled" | "idle";

export type DocumentLibrarySortField = "updated_at" | "file_path";
export type DocumentLibrarySortDirection = "asc" | "desc";

export type DocumentLibraryFilter = "all" | "ready" | "processing" | "failed";

export type DocumentLibraryStatusCounts = Partial<Record<DocumentLibraryStatus, number>>;

export type DocumentLibraryRow = {
  id: string;
  name: string;
  filePath?: string | null;
  modifiedAt?: string | null;
  sizeBytes?: number | null;
  status: DocumentLibraryStatus;
  statusLabel: string;
  statusDetail?: string | null;
  progress?: number | null;
  canRetry: boolean;
  canDelete: boolean;
  canPreview: boolean;
  source: DocumentTableRow;
};

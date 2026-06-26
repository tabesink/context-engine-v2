import { getUploadStageCopy, type UploadStageTone } from "@/features/documents/upload-stage-copy";
import type { DocumentTableRow } from "@/lib/api/documents";
import type { DocumentLibraryRow, DocumentLibraryStatus } from "@/features/documents/document-library.types";

type AdapterOptions = {
  isAdmin: boolean;
  domainLabel?: string | null;
};

function mapToneToStatus(tone: UploadStageTone): DocumentLibraryStatus {
  if (tone === "ready") return "ready";
  if (tone === "failed") return "failed";
  if (tone === "canceled") return "canceled";
  if (tone === "pending") return "queued";
  return "processing";
}

function normalizeStatusFromRow(status: string): DocumentLibraryStatus {
  if (status === "ready") return "ready";
  if (status === "failed") return "failed";
  if (status === "uploaded") return "queued";
  if (status === "indexing") return "processing";
  return "idle";
}

function isPreviewableRow(row: DocumentTableRow) {
  if (row.status !== "ready") return false;
  if (row.content_type?.toLowerCase() === "application/pdf") return true;
  return row.filename.toLowerCase().endsWith(".pdf") || row.file_path.toLowerCase().endsWith(".pdf");
}

function detailList(row: DocumentTableRow, lifecycleLabel: string | null, stageLabel: string | null, copy: ReturnType<typeof getUploadStageCopy>) {
  const details: string[] = [];

  if (row.error_msg) details.push(row.error_msg);
  if (copy.rawMessage && copy.rawMessage !== row.error_msg) details.push(copy.rawMessage);
  if (copy.hintLabel) details.push(copy.hintLabel);
  if (copy.staleHintLabel) details.push(copy.staleHintLabel);
  if (lifecycleLabel) details.push(`lifecycle ${lifecycleLabel}`);
  if (stageLabel) details.push(`stage ${stageLabel}`);

  return details.join(" • ") || null;
}

export function toDocumentLibraryRow(row: DocumentTableRow, options: AdapterOptions): DocumentLibraryRow {
  const copy = getUploadStageCopy({
    status: row.status,
    stage: row.processing?.stage,
    message: row.processing?.message,
    lifecycleState: row.processing?.lifecycle_state,
    domainLabel: options.domainLabel ?? null,
    isStale: row.processing?.is_stale,
  });
  const lifecycleLabel = row.processing?.lifecycle_state ? row.processing.lifecycle_state.replaceAll("_", " ") : null;
  const status =
    row.processing?.lifecycle_state === "queued" || row.processing?.stage === "register_upload"
      ? "queued"
      : row.processing
        ? mapToneToStatus(copy.stateTone)
        : normalizeStatusFromRow(row.status);

  return {
    id: row.id,
    name: row.file_path || row.filename || "Untitled document",
    filePath: row.file_path,
    modifiedAt: row.updated_at,
    sizeBytes: row.content_length,
    status,
    statusLabel: copy.primaryLabel,
    statusDetail: detailList(row, lifecycleLabel, copy.rawStage, copy),
    progress: null,
    canRetry: options.isAdmin && row.processing?.can_retry === true,
    canDelete: options.isAdmin,
    canPreview: isPreviewableRow(row),
    source: row,
  };
}

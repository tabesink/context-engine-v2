import { describe, expect, it } from "vitest";

import { toDocumentLibraryRow } from "@/features/documents/document-library-row-adapter";
import type { DocumentTableRow } from "@/lib/api/documents";

function makeRow(overrides: Partial<DocumentTableRow> = {}): DocumentTableRow {
  return {
    id: "doc-1",
    file_path: "reports/manual.pdf",
    filename: "manual.pdf",
    content_type: "application/pdf",
    content_summary: "Manual",
    content_length: 1024,
    status: "indexing",
    created_at: "2026-06-03T18:11:00Z",
    updated_at: "2026-06-03T18:11:00Z",
    chunks_count: 2,
    error_msg: null,
    metadata: {},
    operation_id: "op-1",
    ...overrides,
  };
}

describe("toDocumentLibraryRow", () => {
  it("maps ready row and previewability", () => {
    const row = toDocumentLibraryRow(makeRow({ status: "ready" }), { isAdmin: false });
    expect(row.status).toBe("ready");
    expect(row.canPreview).toBe(true);
    expect(row.canDelete).toBe(false);
  });

  it("maps queued and processing statuses from stage copy", () => {
    const queuedRow = toDocumentLibraryRow(
      makeRow({
        status: "uploaded",
        processing: {
          stage: "register_upload",
          lifecycle_state: "queued",
          message: "Queued",
          can_retry: false,
          can_cancel: true,
          is_stale: false,
          lightrag_started: false,
          operation_status: "queued",
          updated_at: "2026-06-03T18:11:00Z",
        },
      }),
      { isAdmin: true },
    );
    expect(queuedRow.status).toBe("queued");

    const processingRow = toDocumentLibraryRow(
      makeRow({
        status: "indexing",
        processing: {
          stage: "submit_to_lightrag",
          lifecycle_state: "lightrag_submission",
          message: "Submitting",
          can_retry: false,
          can_cancel: false,
          is_stale: false,
          lightrag_started: true,
          operation_status: "running",
          updated_at: "2026-06-03T18:11:00Z",
        },
      }),
      { isAdmin: true, domainLabel: "engineering" },
    );
    expect(processingRow.status).toBe("processing");
  });

  it("maps failed and canceled tones", () => {
    const failed = toDocumentLibraryRow(
      makeRow({
        status: "failed",
        error_msg: "Failed parse",
        processing: {
          stage: "failed",
          lifecycle_state: "failed",
          message: "Failed parse",
          can_retry: true,
          can_cancel: false,
          is_stale: false,
          lightrag_started: false,
          operation_status: "failed",
          updated_at: "2026-06-03T18:11:00Z",
        },
      }),
      { isAdmin: true },
    );
    expect(failed.status).toBe("failed");

    const canceled = toDocumentLibraryRow(
      makeRow({
        status: "indexing",
        processing: {
          stage: "canceled",
          lifecycle_state: "canceled",
          message: "Canceled",
          can_retry: false,
          can_cancel: false,
          is_stale: false,
          lightrag_started: false,
          operation_status: "canceled",
          updated_at: "2026-06-03T18:11:00Z",
        },
      }),
      { isAdmin: true },
    );
    expect(canceled.status).toBe("canceled");
  });

  it("builds status detail from stale and lifecycle diagnostics", () => {
    const row = toDocumentLibraryRow(
      makeRow({
        processing: {
          stage: "poll_remote_indexing",
          lifecycle_state: "remote_indexing",
          message: "Waiting on LightRAG",
          can_retry: false,
          can_cancel: false,
          is_stale: true,
          lightrag_started: true,
          operation_status: "running",
          updated_at: "2026-06-03T18:11:00Z",
        },
      }),
      { isAdmin: true, domainLabel: "domain-a" },
    );
    expect(row.statusDetail).toContain("Remote indexing status may be stale.");
    expect(row.statusDetail).toContain("lifecycle remote indexing");
    expect(row.statusDetail).toContain("stage poll_remote_indexing");
  });

  it("gates retry and delete by admin role while preserving row retry capability", () => {
    const adminRow = toDocumentLibraryRow(
      makeRow({
        processing: {
          stage: "failed",
          lifecycle_state: "failed",
          message: "Failed",
          can_retry: true,
          can_cancel: false,
          is_stale: false,
          lightrag_started: false,
          operation_status: "failed",
          updated_at: "2026-06-03T18:11:00Z",
        },
      }),
      { isAdmin: true },
    );
    expect(adminRow.canRetry).toBe(true);
    expect(adminRow.canDelete).toBe(true);

    const viewerRow = toDocumentLibraryRow(makeRow({ processing: { can_retry: true } }), { isAdmin: false });
    expect(viewerRow.canRetry).toBe(false);
    expect(viewerRow.canDelete).toBe(false);
  });
});

/* @vitest-environment jsdom */

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/client";
import type { AdminDocumentUploadResponse } from "@/lib/api/admin-documents";
import { DocumentUploadDialog, type ActiveDocumentUpload } from "@/features/documents/DocumentUploadDialog";
import * as stageCopy from "@/features/documents/upload-stage-copy";

const { adminDocumentsApiMock } = vi.hoisted(() => ({
  adminDocumentsApiMock: {
    uploadToDomain: vi.fn(),
    processingStatusFromUpload: vi.fn(),
    cancelIngestion: vi.fn(),
  },
}));

vi.mock("@/lib/api/admin-documents", () => ({
  adminDocumentsApi: adminDocumentsApiMock,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DocumentUploadDialog upload validation failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminDocumentsApiMock.uploadToDomain.mockRejectedValue(
      new APIError(
        "Active parser profile 'reducto-cloud' is missing required secret 'REDUCTO_API_KEY'",
        400,
        {
          detail:
            "Active parser profile 'reducto-cloud' is missing required secret 'REDUCTO_API_KEY'",
        },
      ),
    );
  });

  it("shows validation failure copy and does not transition into durable upload polling", async () => {
    const onUploaded = vi.fn();
    render(
      <DocumentUploadDialog
        open
        domain={{ id: "fatigue" } as never}
        onOpenChange={() => undefined}
        onUploaded={onUploaded}
      />,
    );

    const input = document.querySelector('input[type="file"]');
    expect(input).toBeTruthy();
    fireEvent.change(input as HTMLInputElement, {
      target: { files: [new File(["hello"], "manual.txt", { type: "text/plain" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));

    await waitFor(() => {
      expect(adminDocumentsApiMock.uploadToDomain).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByText(
        "Active parser profile 'reducto-cloud' is missing required secret 'REDUCTO_API_KEY'",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Validation failed before registration.")).toBeTruthy();
    expect(screen.getByText("No document was registered.")).toBeTruthy();
    expect(screen.getByText("LightRAG was not started.")).toBeTruthy();
    expect(onUploaded).not.toHaveBeenCalled();
    expect(adminDocumentsApiMock.processingStatusFromUpload).not.toHaveBeenCalled();
  });
});

describe("DocumentUploadDialog shared stage copy", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    adminDocumentsApiMock.uploadToDomain.mockReset();
    adminDocumentsApiMock.processingStatusFromUpload.mockReset();
  });

  it("renders labels from the shared mapper output", async () => {
    vi.spyOn(stageCopy, "getUploadStageCopy").mockReturnValue({
      primaryLabel: "parsing document",
      statusLabel: "processing",
      stateTone: "active",
      rawStage: "parse_document_structure",
      rawMessage: "Parsing document structure",
      isLightragPhase: false,
      isPreLightragPhase: true,
      hintLabel: "LightRAG has not started yet.",
      staleHintLabel: null,
    });
    adminDocumentsApiMock.processingStatusFromUpload.mockResolvedValue({
      document: {
        document_id: "doc-1",
        filename: "manual.txt",
        status: "indexing",
        stage: "parse_document_structure",
        message: "Parsing document structure",
        lifecycle_state: "parser",
        lightrag_started: false,
        can_retry: false,
        can_cancel: false,
        is_stale: false,
        operation_id: "op-1",
        operation_status: "running",
        updated_at: "2026-06-03T18:11:00Z",
      },
      domain: {
        domain_id: "fatigue",
        state: "ready",
        is_busy: false,
        is_stale: false,
      },
      diagnostics: {
        is_stale: false,
        last_remote_check_at: null,
        last_remote_status: null,
      },
    });

    render(
      <DocumentUploadDialog
        open
        domain={{ id: "fatigue" } as never}
        onOpenChange={() => undefined}
        onUploaded={() => undefined}
        activeUpload={{
          documentId: "doc-1",
          operationId: "op-1",
          uploadResponse: {
            document: {
              id: "doc-1",
              filename: "manual.txt",
              content_type: "text/plain",
              status: "indexing",
              created_at: "2026-06-03T18:11:00Z",
              updated_at: "2026-06-03T18:11:00Z",
              metadata: {},
            },
            operation_id: "op-1",
            operation: {
              id: "op-1",
              type: "document_ingest",
              status: "running",
              stage: "parse_document_structure",
              message: "Parsing document structure",
            },
          },
          processingStatus: null,
        }}
      />,
    );

    await waitFor(() => {
      expect(document.body.textContent).toContain("parsing document");
      expect(document.body.textContent).toContain("processing");
      expect(document.body.textContent).toContain("stage parse_document_structure");
    });
  });

  it("keeps selected local state compact and does not show progress timeline before upload starts", async () => {
    render(
      <DocumentUploadDialog
        open
        domain={{ id: "fatigue" } as never}
        onOpenChange={() => undefined}
        onUploaded={() => undefined}
      />,
    );

    const input = document.querySelector('input[type="file"]');
    expect(input).toBeTruthy();
    fireEvent.change(input as HTMLInputElement, {
      target: { files: [new File(["hello"], "very-long-document-name-that-should-not-stretch-layout.txt", { type: "text/plain" })] },
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Choose another file" })).toBeTruthy();
    });
    expect(screen.queryByText("Drop or browse for a document")).toBeNull();

    expect(screen.queryByText("Uploading file")).toBeNull();
    expect(screen.queryByText("Register document")).toBeNull();
  });

  it("marks uploading step active while browser upload is in progress", async () => {
    let resolveUpload!: (value: AdminDocumentUploadResponse) => void;
    const uploadPromise = new Promise<AdminDocumentUploadResponse>((resolve) => {
      resolveUpload = resolve;
    });
    adminDocumentsApiMock.uploadToDomain.mockReturnValue(uploadPromise);
    adminDocumentsApiMock.processingStatusFromUpload.mockResolvedValue({
      document: {
        document_id: "doc-1",
        filename: "manual.txt",
        status: "indexing",
        lifecycle_state: "queued",
        lightrag_started: false,
        can_retry: false,
        can_cancel: true,
        is_stale: false,
        updated_at: "2026-06-03T18:11:00Z",
      },
      domain: {
        domain_id: "fatigue",
        state: "ready",
        is_busy: false,
        is_stale: false,
      },
      diagnostics: {
        is_stale: false,
      },
    });

    render(
      <DocumentUploadDialog
        open
        domain={{ id: "fatigue" } as never}
        onOpenChange={() => undefined}
        onUploaded={() => undefined}
      />,
    );

    const input = document.querySelector('input[type="file"]');
    expect(input).toBeTruthy();
    fireEvent.change(input as HTMLInputElement, {
      target: { files: [new File(["hello"], "manual.txt", { type: "text/plain" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));

    await waitFor(() => {
      expect(adminDocumentsApiMock.uploadToDomain).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Uploading..." })).toBeTruthy();
      const activeRow = document.querySelector('[data-state="active"]');
      expect(activeRow?.textContent).toContain("Uploading file");
    });

    resolveUpload({
      document: {
        id: "doc-1",
        filename: "manual.txt",
        content_type: "text/plain",
        status: "indexing",
        created_at: "2026-06-03T18:11:00Z",
        updated_at: "2026-06-03T18:11:00Z",
        metadata: {},
      },
      operation_id: "op-1",
      operation: {
        id: "op-1",
        type: "document_ingest",
        status: "queued",
      },
    });
  });
});

describe("DocumentUploadDialog durable reopen behavior", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    adminDocumentsApiMock.uploadToDomain.mockResolvedValue({
      document: {
        id: "doc-1",
        filename: "manual.txt",
        content_type: "text/plain",
        status: "indexing",
        created_at: "2026-06-03T18:11:00Z",
        updated_at: "2026-06-03T18:11:00Z",
        metadata: {},
      },
      operation_id: "op-1",
      operation: {
        id: "op-1",
        type: "document_ingest",
        status: "queued",
        stage: "register_upload",
        message: "Registered upload for processing",
      },
    });
    adminDocumentsApiMock.processingStatusFromUpload.mockResolvedValue({
      document: {
        document_id: "doc-1",
        filename: "manual.txt",
        status: "indexing",
        stage: "register_upload",
        message: "Registered upload for processing",
        lifecycle_state: "queued",
        lightrag_started: false,
        can_retry: false,
        can_cancel: true,
        is_stale: false,
        operation_id: "op-1",
        operation_status: "queued",
        updated_at: "2026-06-03T18:11:00Z",
      },
      domain: {
        domain_id: "fatigue",
        state: "ready",
        is_busy: false,
        is_stale: false,
      },
      diagnostics: {
        is_stale: false,
        last_remote_check_at: null,
        last_remote_status: null,
      },
    });
    adminDocumentsApiMock.cancelIngestion.mockResolvedValue({
      document_id: "doc-1",
      operation_id: "op-1",
      status: "canceled",
    });
  });

  it("shows durable upload status again after close and reopen", async () => {
    function Harness() {
      const [open, setOpen] = React.useState(true);
      const [activeUpload, setActiveUpload] = React.useState<ActiveDocumentUpload | null>({
        documentId: "doc-1",
        operationId: "op-1",
        uploadResponse: {
          document: {
            id: "doc-1",
            filename: "manual.txt",
            content_type: "text/plain",
            status: "indexing",
            created_at: "2026-06-03T18:11:00Z",
            updated_at: "2026-06-03T18:11:00Z",
            metadata: {},
          },
          operation_id: "op-1",
          operation: {
            id: "op-1",
            type: "document_ingest",
            status: "queued",
            stage: "register_upload",
            message: "Registered upload for processing",
          },
        },
        processingStatus: {
          document: {
            document_id: "doc-1",
            filename: "manual.txt",
            status: "indexing",
            stage: "register_upload",
            message: "Registered upload for processing",
            lifecycle_state: "queued",
            lightrag_started: false,
            can_retry: false,
            can_cancel: true,
            is_stale: false,
            operation_id: "op-1",
            operation_status: "queued",
            updated_at: "2026-06-03T18:11:00Z",
          },
          domain: {
            domain_id: "fatigue",
            state: "ready",
            is_busy: false,
            is_stale: false,
          },
          diagnostics: {
            is_stale: false,
            last_remote_check_at: null,
            last_remote_status: null,
          },
        },
      });
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Reopen
          </button>
          <DocumentUploadDialog
            open={open}
            domain={{ id: "fatigue" } as never}
            onOpenChange={setOpen}
            onUploaded={() => undefined}
            activeUpload={activeUpload}
            onActiveUploadChange={setActiveUpload}
          />
        </div>
      );
    }

    render(<Harness />);

    expect(await screen.findByText("operation op-1")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));

    expect(await screen.findByText("operation op-1")).toBeTruthy();
  });

  it("stops repolling when the active upload reaches terminal state", async () => {
    render(
      <DocumentUploadDialog
        open
        domain={{ id: "fatigue" } as never}
        onOpenChange={() => undefined}
        onUploaded={() => undefined}
        activeUpload={{
          documentId: "doc-1",
          operationId: "op-1",
          uploadResponse: {
            document: {
              id: "doc-1",
              filename: "manual.txt",
              content_type: "text/plain",
              status: "indexing",
              created_at: "2026-06-03T18:11:00Z",
              updated_at: "2026-06-03T18:11:00Z",
              metadata: {},
            },
            operation_id: "op-1",
            operation: {
              id: "op-1",
              type: "document_ingest",
              status: "queued",
              stage: "register_upload",
              message: "Registered upload for processing",
            },
          },
          processingStatus: {
            document: {
              document_id: "doc-1",
              filename: "manual.txt",
              status: "ready",
              stage: "complete",
              message: "Document is ready",
              lifecycle_state: "ready",
              lightrag_started: true,
              can_retry: false,
              can_cancel: false,
              is_stale: false,
              operation_id: "op-1",
              operation_status: "completed",
              updated_at: "2026-06-03T18:11:00Z",
            },
            domain: {
              domain_id: "fatigue",
              state: "ready",
              is_busy: false,
              is_stale: false,
            },
            diagnostics: {
              is_stale: false,
              last_remote_check_at: "2026-06-03T18:11:00Z",
              last_remote_status: "ready",
            },
          },
        }}
        onActiveUploadChange={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("ready")).toBeTruthy();
    });
    expect(adminDocumentsApiMock.processingStatusFromUpload).not.toHaveBeenCalled();
  });

  it("shows cancel for queued durable status and clears active upload after successful cancel", async () => {
    function Harness() {
      const [activeUpload, setActiveUpload] = React.useState<ActiveDocumentUpload | null>({
        documentId: "doc-1",
        operationId: "op-1",
        uploadResponse: {
          document: {
            id: "doc-1",
            filename: "manual.txt",
            content_type: "text/plain",
            status: "indexing",
            created_at: "2026-06-03T18:11:00Z",
            updated_at: "2026-06-03T18:11:00Z",
            metadata: {},
          },
          operation_id: "op-1",
          operation: {
            id: "op-1",
            type: "document_ingest",
            status: "queued",
            stage: "register_upload",
            message: "Registered upload for processing",
          },
        },
        processingStatus: {
          document: {
            document_id: "doc-1",
            filename: "manual.txt",
            status: "indexing",
            stage: "register_upload",
            message: "Registered upload for processing",
            lifecycle_state: "queued",
            lightrag_started: false,
            can_retry: false,
            can_cancel: true,
            is_stale: false,
            operation_id: "op-1",
            operation_status: "queued",
            updated_at: "2026-06-03T18:11:00Z",
          },
          domain: {
            domain_id: "fatigue",
            state: "ready",
            is_busy: false,
            is_stale: false,
          },
          diagnostics: {
            is_stale: false,
            last_remote_check_at: null,
            last_remote_status: null,
          },
        },
      });
      return (
        <div>
          <p data-testid="active-upload-state">{activeUpload ? "active" : "cleared"}</p>
          <DocumentUploadDialog
            open
            domain={{ id: "fatigue" } as never}
            onOpenChange={() => undefined}
            onUploaded={() => undefined}
            activeUpload={activeUpload}
            onActiveUploadChange={setActiveUpload}
          />
        </div>
      );
    }

    render(<Harness />);

    fireEvent.click(screen.getByRole("button", { name: "Cancel queued upload" }));

    await waitFor(() => {
      expect(adminDocumentsApiMock.cancelIngestion).toHaveBeenCalledWith("doc-1");
    });
    await waitFor(() => {
      expect(screen.getByTestId("active-upload-state").textContent).toBe("cleared");
    });
  });

  it("hides cancel and explains why once LightRAG submission has started", async () => {
    render(
      <DocumentUploadDialog
        open
        domain={{ id: "fatigue" } as never}
        onOpenChange={() => undefined}
        onUploaded={() => undefined}
        activeUpload={{
          documentId: "doc-1",
          operationId: "op-1",
          uploadResponse: {
            document: {
              id: "doc-1",
              filename: "manual.txt",
              content_type: "text/plain",
              status: "indexing",
              created_at: "2026-06-03T18:11:00Z",
              updated_at: "2026-06-03T18:11:00Z",
              metadata: {},
            },
            operation_id: "op-1",
            operation: {
              id: "op-1",
              type: "document_ingest",
              status: "running",
              stage: "submit_to_lightrag",
              message: "Submitting source chunks to LightRAG",
            },
          },
          processingStatus: {
            document: {
              document_id: "doc-1",
              filename: "manual.txt",
              status: "indexing",
              stage: "poll_remote_indexing",
              message: "Waiting for LightRAG",
              lifecycle_state: "remote_indexing",
              lightrag_started: true,
              can_retry: false,
              can_cancel: false,
              is_stale: false,
              operation_id: "op-1",
              operation_status: "running",
              updated_at: "2026-06-03T18:11:00Z",
            },
            domain: {
              domain_id: "fatigue",
              state: "indexing",
              is_busy: true,
              is_stale: false,
            },
            diagnostics: {
              is_stale: false,
              last_remote_check_at: "2026-06-03T18:11:00Z",
              last_remote_status: "processing",
            },
          },
        }}
      />,
    );

    expect(screen.queryByRole("button", { name: "Cancel queued upload" })).toBeNull();
    expect(
      screen.getByText("Cancellation is unavailable after LightRAG submission starts."),
    ).toBeTruthy();
    expect(adminDocumentsApiMock.cancelIngestion).not.toHaveBeenCalled();
  });
});

/* @vitest-environment jsdom */

import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentRoute } from "@/features/documents/DocumentRoute";

const {
  adminDocumentsApiMock,
  getDomainDocumentsPaginatedMock,
  getDocumentProcessingStatusMock,
  documentTablePropsSpy,
  documentToolbarPropsSpy,
  uploadDialogPropsSpy,
  lightRagStoreState,
  authStoreState,
} = vi.hoisted(() => ({
  adminDocumentsApiMock: {
    domainProcessingStatus: vi.fn(),
    domainDocumentsProcessingStatus: vi.fn(),
    retryIngestion: vi.fn(),
    deleteDomainDocuments: vi.fn(),
  },
  getDomainDocumentsPaginatedMock: vi.fn(),
  getDocumentProcessingStatusMock: vi.fn(),
  documentTablePropsSpy: vi.fn(),
  documentToolbarPropsSpy: vi.fn(),
  uploadDialogPropsSpy: vi.fn(),
  lightRagStoreState: {
    selectedDomainId: "domain-1",
    selectedDomain: { domain_id: "domain-1", workspace: "Domain One" },
    status: "ready" as const,
    error: null as string | null,
    loadDomains: vi.fn(async () => undefined),
  },
  authStoreState: {
    isAdmin: true,
  },
}));

vi.mock("@/lib/api/admin-documents", () => ({
  adminDocumentsApi: adminDocumentsApiMock,
  parseDocumentStatus: (value: unknown) => {
    if (value === "uploaded") return "uploaded";
    if (value === "indexing") return "indexing";
    if (value === "ready") return "ready";
    if (value === "failed") return "failed";
    if (value === "deleted") return "deleted";
    return null;
  },
}));

vi.mock("@/lib/api/documents", () => ({
  getDomainDocumentsPaginated: getDomainDocumentsPaginatedMock,
  getDocumentProcessingStatus: getDocumentProcessingStatusMock,
}));

vi.mock("@/stores/auth-store", () => ({
  selectIsAdmin: () => authStoreState.isAdmin,
  useAuthStore: (selector: (value: { user: { role: "admin" | "viewer" } }) => unknown) =>
    selector({ user: { role: authStoreState.isAdmin ? "admin" : "viewer" } }),
}));

vi.mock("@/stores/lightrag-domain-store", () => ({
  useLightRagDomainStore: (
    selector: (value: {
      selectedDomainId: string | null;
      selectedDomain: { domain_id: string; workspace: string } | null;
      status: "idle" | "loading" | "ready" | "error";
      error: string | null;
      loadDomains: () => Promise<void>;
    }) => unknown,
  ) => selector(lightRagStoreState),
}));

vi.mock("@/components/lightrag/LightRagDomainSelector", () => ({
  LightRagDomainSelector: () => <div data-testid="domain-selector">domain selector</div>,
}));

vi.mock("@/features/documents/DocumentTable", () => ({
  DocumentLibraryTable: (props: Record<string, unknown>) => {
    documentTablePropsSpy(props);
    return <div data-testid="document-table">table</div>;
  },
}));

vi.mock("@/features/documents/DocumentLibraryToolbar", () => ({
  DocumentLibraryHeaderActions: (props: Record<string, unknown>) => {
    documentToolbarPropsSpy(props);
    return <div data-testid="document-toolbar">toolbar</div>;
  },
}));

vi.mock("@/features/documents/DocumentUploadDialog", () => ({
  DocumentUploadDialog: (props: {
    open: boolean;
    onUploaded: (upload: {
      document: { id: string; filename: string; content_type: string; status: string; created_at: string; updated_at: string; metadata: Record<string, unknown> };
      operation_id: string;
      operation: { id: string; type: string; status: string; stage: string; message: string };
    }) => void;
  }) => (
    <>
      {uploadDialogPropsSpy(props)}
      <button
        type="button"
        onClick={() =>
          props.onUploaded({
            document: {
              id: "doc-upload",
              filename: "upload.txt",
              content_type: "text/plain",
              status: "indexing",
              created_at: "2026-06-03T18:11:00Z",
              updated_at: "2026-06-03T18:11:00Z",
              metadata: {},
            },
            operation_id: "op-upload",
            operation: {
              id: "op-upload",
              type: "document_ingest",
              status: "queued",
              stage: "register_upload",
              message: "Registered upload",
            },
          })
        }
      >
        simulate upload
      </button>
    </>
  ),
}));

function createResponse({
  status = "ready",
  lifecycleState,
  counts,
  pagination,
  row,
}: {
  status?: string;
  lifecycleState?: string;
  counts?: Record<string, number>;
  pagination?: Partial<{
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
    has_next: boolean;
    has_prev: boolean;
  }>;
  row?: Partial<{
    id: string;
    file_path: string;
    filename: string;
    content_summary: string;
    content_length: number;
    status: string;
    created_at: string;
    updated_at: string;
    chunks_count: number;
    error_msg: string | null;
    metadata: Record<string, unknown>;
  }>;
}) {
  return {
    documents: [
      {
        id: row?.id ?? "doc-row-1",
        file_path: row?.file_path ?? "docs/manual.txt",
        filename: row?.filename ?? "manual.txt",
        content_summary: row?.content_summary ?? "Manual",
        content_length: row?.content_length ?? 10,
        status: row?.status ?? status,
        created_at: row?.created_at ?? "2026-06-03T18:11:00Z",
        updated_at: row?.updated_at ?? "2026-06-03T18:11:00Z",
        chunks_count: row?.chunks_count ?? 1,
        error_msg: row?.error_msg ?? null,
        metadata: row?.metadata ?? {},
        processing: lifecycleState
          ? {
              lifecycle_state: lifecycleState,
              stage: "stage",
              message: "message",
              can_retry: false,
              can_cancel: false,
              is_stale: false,
            }
          : undefined,
      },
    ],
    pagination: {
      page: 1,
      page_size: 50,
      total_count: 1,
      total_pages: 1,
      has_next: false,
      has_prev: false,
      ...pagination,
    },
    status_counts: counts ?? { ready: 1 },
  };
}

describe("DocumentRoute polling behavior", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    authStoreState.isAdmin = true;
    lightRagStoreState.selectedDomainId = "domain-1";
    lightRagStoreState.selectedDomain = { domain_id: "domain-1", workspace: "Domain One" };
    lightRagStoreState.status = "ready";
    lightRagStoreState.error = null;
    adminDocumentsApiMock.domainProcessingStatus.mockResolvedValue({ is_busy: false, is_stale: false });
    adminDocumentsApiMock.domainDocumentsProcessingStatus.mockResolvedValue({
      domain: { domain_id: "domain-1", state: "ready", is_busy: false, is_stale: false },
      documents: [],
    });
    getDocumentProcessingStatusMock.mockResolvedValue({
      document: {
        document_id: "doc-row-1",
        filename: "manual.txt",
        status: "uploaded",
        stage: "register_upload",
        message: "Queued for worker",
        lifecycle_state: "queued",
        lightrag_started: false,
        can_retry: false,
        can_cancel: true,
        is_stale: false,
        operation_id: "op-viewer",
        operation_status: "queued",
        updated_at: "2026-06-03T18:11:00Z",
      },
      domain: {
        domain_id: "domain-1",
        state: "indexing",
        is_busy: true,
        is_stale: false,
      },
      diagnostics: {
        is_stale: false,
        last_remote_check_at: null,
        last_remote_status: null,
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  async function flushInitialLoad() {
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });
  }

  async function flushPromises() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  async function flushScheduledLoad() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flushPromises();
  }

  it("polls while active rows are visible", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(createResponse({ status: "indexing", counts: { indexing: 1 } }));

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(4000);
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(2);
  });

  it("stops polling when rows and counts are terminal", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(createResponse({ status: "ready", lifecycleState: "ready" }));

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(12000);

    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(1);
  });

  it("keeps polling while selected domain is busy even with terminal rows", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(createResponse({ status: "ready", lifecycleState: "ready" }));
    adminDocumentsApiMock.domainProcessingStatus.mockResolvedValue({ is_busy: true, is_stale: false });

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(4000);
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(2);
  });

  it("keeps polling when an active upload exists even if table rows are terminal", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(createResponse({ status: "ready", lifecycleState: "ready" }));

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "simulate upload" }));
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(4000);
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(3);
  });

  it("renders paginated rows when admin processing enrichment fails", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(
      createResponse({
        status: "uploaded",
        row: {
          id: "doc-admin",
          filename: "admin-uploaded.txt",
          file_path: "docs/admin-uploaded.txt",
        },
      }),
    );
    adminDocumentsApiMock.domainProcessingStatus.mockRejectedValueOnce(new Error("domain summary unavailable"));
    adminDocumentsApiMock.domainDocumentsProcessingStatus.mockRejectedValueOnce(new Error("document status unavailable"));

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();

    const latestTableProps = documentTablePropsSpy.mock.calls.at(-1)?.[0] as {
      rows: Array<{ id: string }>;
      error: string | null;
    };
    expect(latestTableProps.rows[0]?.id).toBe("doc-admin");
    expect(latestTableProps.error).toBeNull();
  });

  it("ignores stale load responses when a newer upload refresh resolves first", async () => {
    const staleResponse = createResponse({
      status: "ready",
      row: { id: "doc-stale", filename: "stale.txt", file_path: "docs/stale.txt" },
    });
    const freshResponse = createResponse({
      status: "uploaded",
      counts: { uploaded: 1 },
      row: { id: "doc-fresh", filename: "fresh.txt", file_path: "docs/fresh.txt" },
    });
    let resolveStale: ((value: ReturnType<typeof createResponse>) => void) | null = null;
    const stalePromise = new Promise<ReturnType<typeof createResponse>>((resolve) => {
      resolveStale = resolve;
    });
    getDomainDocumentsPaginatedMock.mockImplementationOnce(() => stalePromise).mockResolvedValueOnce(freshResponse);

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "simulate upload" }));
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(2);

    let latestTableProps = documentTablePropsSpy.mock.calls.at(-1)?.[0] as { rows: Array<{ id: string }> };
    expect(latestTableProps.rows[0]?.id).toBe("doc-fresh");

    resolveStale?.(staleResponse);
    await flushPromises();

    latestTableProps = documentTablePropsSpy.mock.calls.at(-1)?.[0] as { rows: Array<{ id: string }> };
    expect(latestTableProps.rows[0]?.id).toBe("doc-fresh");
  });

  it("resets to page 1 and all filter after upload when current view can hide processing rows", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(
      createResponse({
        pagination: {
          page: 1,
          total_pages: 2,
          has_next: true,
          has_prev: false,
        },
        counts: {
          ready: 1,
          uploaded: 1,
        },
      }),
    );

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();

    const tableProps = documentTablePropsSpy.mock.calls.at(-1)?.[0] as {
      onStatusFilterChange: (filter: "all" | "ready" | "processing" | "failed") => void;
    };
    await act(async () => {
      tableProps.onStatusFilterChange("ready");
    });
    await flushScheduledLoad();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await flushScheduledLoad();
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({ page: 2, status_filter: "ready" });

    fireEvent.click(screen.getByRole("button", { name: "simulate upload" }));
    await flushPromises();
    await flushScheduledLoad();

    const latestRequest = getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1];
    expect(latestRequest).toMatchObject({ page: 1 });
    expect(latestRequest).not.toHaveProperty("status_filter");
    expect(latestRequest).not.toHaveProperty("status_filters");
    const latestTableProps = documentTablePropsSpy.mock.calls.at(-1)?.[0] as { statusFilter: string };
    expect(latestTableProps.statusFilter).toBe("all");
  });

  it("clears search query after upload when current query hides the new document", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(createResponse({ status: "ready" }));

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();

    const toolbarProps = documentToolbarPropsSpy.mock.calls.at(-1)?.[0] as {
      onQueryChange: (query: string) => void;
    };
    await act(async () => {
      toolbarProps.onQueryChange("manual");
    });
    await flushScheduledLoad();
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({ q: "manual" });

    fireEvent.click(screen.getByRole("button", { name: "simulate upload" }));
    await flushPromises();
    await flushScheduledLoad();

    const latestRequest = getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1];
    expect(latestRequest).not.toHaveProperty("q");
  });

  it("merges lifecycle status for non-admin rows without calling admin-only endpoints", async () => {
    authStoreState.isAdmin = false;
    getDomainDocumentsPaginatedMock.mockResolvedValue(createResponse({ status: "uploaded" }));

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();

    expect(adminDocumentsApiMock.domainProcessingStatus).not.toHaveBeenCalled();
    expect(adminDocumentsApiMock.domainDocumentsProcessingStatus).not.toHaveBeenCalled();
    expect(getDocumentProcessingStatusMock).toHaveBeenCalledWith("doc-row-1");
    const latestCall = documentTablePropsSpy.mock.calls.at(-1)?.[0] as { rows?: Array<{ processing?: { lifecycle_state?: string } }> };
    expect(latestCall.rows?.[0]?.processing?.lifecycle_state).toBe("queued");
    expect(latestCall).toMatchObject({ isAdmin: false });
  });

  it("sends q only when search query is non-empty", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(createResponse({ status: "ready" }));

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(1);

    const latestToolbarProps = documentToolbarPropsSpy.mock.calls.at(-1)?.[0] as {
      onQueryChange: (query: string) => void;
    };
    await act(async () => {
      latestToolbarProps.onQueryChange("manual");
    });
    await flushScheduledLoad();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(2);
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({
      page: 1,
      q: "manual",
    });

    await act(async () => {
      latestToolbarProps.onQueryChange("   ");
    });
    await flushScheduledLoad();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(3);
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).not.toHaveProperty("q");
  });

  it("maps status column filter to existing status filter request contract", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(
      createResponse({
        counts: {
          ready: 3,
          uploaded: 1,
          indexing: 2,
        },
      }),
    );

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock).toHaveBeenCalledTimes(1);

    const latestTableProps = documentTablePropsSpy.mock.calls.at(-1)?.[0] as {
      onStatusFilterChange: (filter: "all" | "ready" | "processing" | "failed") => void;
    };

    await act(async () => {
      latestTableProps.onStatusFilterChange("ready");
    });
    await flushScheduledLoad();
    const callsAfterReady = getDomainDocumentsPaginatedMock.mock.calls.length;
    expect(callsAfterReady).toBeGreaterThanOrEqual(2);
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({
      status_filter: "ready",
      page: 1,
    });
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).not.toHaveProperty("status_filters");

    await act(async () => {
      latestTableProps.onStatusFilterChange("processing");
    });
    await flushScheduledLoad();
    const callsAfterProcessing = getDomainDocumentsPaginatedMock.mock.calls.length;
    expect(callsAfterProcessing).toBeGreaterThan(callsAfterReady);
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({
      status_filters: ["uploaded", "indexing"],
      page: 1,
    });
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).not.toHaveProperty("status_filter");

    await act(async () => {
      latestTableProps.onStatusFilterChange("all");
    });
    await flushScheduledLoad();
    const callsAfterAll = getDomainDocumentsPaginatedMock.mock.calls.length;
    expect(callsAfterAll).toBeGreaterThan(callsAfterProcessing);
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).not.toHaveProperty("status_filter");
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).not.toHaveProperty("status_filters");
  });

  it("resets pagination to page 1 when search, status filter, or sort changes", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(
      createResponse({
        pagination: {
          page: 1,
          total_pages: 2,
          has_next: true,
          has_prev: false,
        },
        counts: {
          ready: 1,
          uploaded: 1,
        },
      }),
    );

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({ page: 1 });

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await flushScheduledLoad();
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({ page: 2 });

    const latestToolbarProps = documentToolbarPropsSpy.mock.calls.at(-1)?.[0] as {
      onQueryChange: (query: string) => void;
    };
    const latestTableProps = documentTablePropsSpy.mock.calls.at(-1)?.[0] as {
      onStatusFilterChange: (filter: "all" | "ready" | "processing" | "failed") => void;
      onSortChange: (sort: { sort_field: "updated_at" | "file_path"; sort_direction: "asc" | "desc" }) => void;
    };

    await act(async () => {
      latestTableProps.onStatusFilterChange("ready");
    });
    await flushScheduledLoad();
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({ page: 1, status_filter: "ready" });

    await act(async () => {
      latestToolbarProps.onQueryChange("contract");
    });
    await flushScheduledLoad();
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({ page: 1, q: "contract" });

    await act(async () => {
      latestTableProps.onSortChange({ sort_field: "file_path", sort_direction: "asc" });
    });
    await flushScheduledLoad();
    expect(getDomainDocumentsPaginatedMock.mock.calls.at(-1)?.[1]).toMatchObject({
      page: 1,
      sort_field: "file_path",
      sort_direction: "asc",
    });
  });

  it("passes status counts to the document table from server response", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(
      createResponse({
        counts: {
          uploaded: 2,
          indexing: 1,
          ready: 4,
        },
      }),
    );

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();

    const latestTableProps = documentTablePropsSpy.mock.calls.at(-1)?.[0] as {
      statusCounts: Record<string, number>;
    };
    expect(latestTableProps.statusCounts).toEqual({
      uploaded: 2,
      indexing: 1,
      ready: 4,
    });
  });

  it("hides admin-only controls for non-admin viewers", async () => {
    authStoreState.isAdmin = false;
    getDomainDocumentsPaginatedMock.mockResolvedValue(createResponse({ status: "ready" }));

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();

    const latestToolbarProps = documentToolbarPropsSpy.mock.calls.at(-1)?.[0] as {
      isAdmin: boolean;
    };
    const latestTableProps = documentTablePropsSpy.mock.calls.at(-1)?.[0] as {
      isAdmin: boolean;
    };
    expect(latestToolbarProps.isAdmin).toBe(false);
    expect(latestTableProps.isAdmin).toBe(false);
    expect(uploadDialogPropsSpy).not.toHaveBeenCalled();
  });

  it("opens upload dialog from toolbar upload action", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(createResponse({ status: "ready" }));

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();

    let latestUploadProps = uploadDialogPropsSpy.mock.calls.at(-1)?.[0] as { open: boolean };
    expect(latestUploadProps.open).toBe(false);

    const latestToolbarProps = documentToolbarPropsSpy.mock.calls.at(-1)?.[0] as {
      onUpload: () => void;
    };
    await act(async () => {
      latestToolbarProps.onUpload();
    });
    await flushPromises();

    latestUploadProps = uploadDialogPropsSpy.mock.calls.at(-1)?.[0] as { open: boolean };
    expect(latestUploadProps.open).toBe(true);
  });

  it("renders heading landmarks and pagination navigation order", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue(
      createResponse({
        pagination: {
          page: 1,
          total_pages: 3,
          has_next: true,
          has_prev: false,
        },
      }),
    );

    render(<DocumentRoute />);
    await flushInitialLoad();
    await flushPromises();

    expect(screen.getByRole("heading", { level: 1, name: "Library" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Document table pagination" })).toBeTruthy();
  });
});

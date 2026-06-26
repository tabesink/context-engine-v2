/* @vitest-environment jsdom */

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentRoute } from "@/features/documents/DocumentRoute";

const { getDomainDocumentsPaginatedMock, getDocumentProcessingStatusMock, fetchDocumentPreviewBlobMock, lightRagStoreState } =
  vi.hoisted(() => ({
    getDomainDocumentsPaginatedMock: vi.fn(),
    getDocumentProcessingStatusMock: vi.fn(),
    fetchDocumentPreviewBlobMock: vi.fn(),
    lightRagStoreState: {
      selectedDomainId: "domain-1",
      selectedDomain: { domain_id: "domain-1", workspace: "Domain One" },
      status: "ready" as const,
      error: null as string | null,
      loadDomains: vi.fn(async () => undefined),
    },
  }));

vi.mock("@/lib/api/admin-documents", () => ({
  adminDocumentsApi: {
    domainProcessingStatus: vi.fn(),
    domainDocumentsProcessingStatus: vi.fn(),
    retryIngestion: vi.fn(),
    deleteDomainDocuments: vi.fn(),
  },
}));

vi.mock("@/lib/api/documents", () => ({
  getDomainDocumentsPaginated: getDomainDocumentsPaginatedMock,
  getDocumentProcessingStatus: getDocumentProcessingStatusMock,
  fetchDocumentPreviewBlob: fetchDocumentPreviewBlobMock,
}));

vi.mock("@/stores/auth-store", () => ({
  selectIsAdmin: () => false,
  useAuthStore: (selector: (value: { user: { role: "admin" | "viewer" } }) => unknown) =>
    selector({ user: { role: "viewer" } }),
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

describe("DocumentRoute PDF preview panel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getDomainDocumentsPaginatedMock.mockResolvedValue({
      documents: [
        {
          id: "doc-1",
          file_path: "docs/manual.pdf",
          filename: "manual.pdf",
          content_type: "application/pdf",
          content_summary: "Operations manual",
          content_length: 123,
          status: "ready",
          created_at: "2026-06-03T18:11:00Z",
          updated_at: "2026-06-03T18:11:00Z",
          chunks_count: 2,
          error_msg: null,
          metadata: {},
        },
      ],
      pagination: {
        page: 1,
        page_size: 50,
        total_count: 1,
        total_pages: 1,
        has_next: false,
        has_prev: false,
      },
      status_counts: { ready: 1 },
    });
    getDocumentProcessingStatusMock.mockResolvedValue({
      document: {
        document_id: "doc-1",
        filename: "manual.pdf",
        status: "ready",
        stage: "ready",
        message: null,
        lifecycle_state: "ready",
        lightrag_started: true,
        can_retry: false,
        can_cancel: false,
        is_stale: false,
        operation_id: "op-1",
        operation_status: "succeeded",
        updated_at: "2026-06-03T18:11:00Z",
      },
      domain: {
        domain_id: "domain-1",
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
    fetchDocumentPreviewBlobMock.mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  });

  afterEach(() => {
    cleanup();
  });

  it("opens preview panel for a ready pdf row", async () => {
    render(<DocumentRoute />);

    const rowLabel = await screen.findByText("docs/manual.pdf");
    const row = rowLabel.closest("tr");
    expect(row).toBeTruthy();
    fireEvent.click(row!);

    expect(await screen.findByRole("complementary", { name: "Document preview panel" })).toBeTruthy();
    expect(fetchDocumentPreviewBlobMock).toHaveBeenCalledWith(
      "doc-1",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("opens preview from keyboard row interaction and restores focus on close", async () => {
    render(<DocumentRoute />);

    const rowLabel = await screen.findByText("docs/manual.pdf");
    const row = rowLabel.closest("tr");
    expect(row).toBeTruthy();
    row?.focus();
    fireEvent.keyDown(row!, { key: "Enter" });

    expect(await screen.findByRole("complementary", { name: "Document preview panel" })).toBeTruthy();

    const closeButton = screen.getAllByRole("button", { name: "Close PDF preview panel" })[0];
    fireEvent.click(closeButton);

    await waitFor(() => {
      expect(screen.queryByRole("complementary", { name: "Document preview panel" })).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(row);
    });
  });

  it("does not open a preview for non-previewable rows", async () => {
    getDomainDocumentsPaginatedMock.mockResolvedValue({
      documents: [
        {
          id: "doc-2",
          file_path: "docs/manual.txt",
          filename: "manual.txt",
          content_type: "text/plain",
          content_summary: "Notes",
          content_length: 44,
          status: "ready",
          created_at: "2026-06-03T18:11:00Z",
          updated_at: "2026-06-03T18:11:00Z",
          chunks_count: 1,
          error_msg: null,
          metadata: {},
        },
      ],
      pagination: {
        page: 1,
        page_size: 50,
        total_count: 1,
        total_pages: 1,
        has_next: false,
        has_prev: false,
      },
      status_counts: { ready: 1 },
    });
    getDocumentProcessingStatusMock.mockResolvedValue({
      document: {
        document_id: "doc-2",
        filename: "manual.txt",
        status: "ready",
        stage: "ready",
        message: null,
        lifecycle_state: "ready",
        lightrag_started: true,
        can_retry: false,
        can_cancel: false,
        is_stale: false,
        operation_id: "op-2",
        operation_status: "succeeded",
        updated_at: "2026-06-03T18:11:00Z",
      },
      domain: {
        domain_id: "domain-1",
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

    render(<DocumentRoute />);

    const rowLabel = await screen.findByText("docs/manual.txt");
    const row = rowLabel.closest("tr");
    expect(row).toBeTruthy();
    fireEvent.click(row!);
    fireEvent.keyDown(row!, { key: "Enter" });
    expect(screen.queryByRole("complementary", { name: "Document preview panel" })).toBeNull();
  });
});

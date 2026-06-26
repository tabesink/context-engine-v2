/* @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentPdfPreview } from "@/features/documents/DocumentPdfPreview";

const { fetchDocumentPreviewBlobMock } = vi.hoisted(() => ({
  fetchDocumentPreviewBlobMock: vi.fn(),
}));

vi.mock("@/lib/api/documents", () => ({
  fetchDocumentPreviewBlob: fetchDocumentPreviewBlobMock,
}));

describe("DocumentPdfPreview", () => {
  const createObjectUrl = vi.fn(() => "blob:preview");
  const revokeObjectUrl = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.URL.createObjectURL = createObjectUrl;
    globalThis.URL.revokeObjectURL = revokeObjectUrl;
  });

  afterEach(() => {
    cleanup();
  });

  it("renders a native PDF object from fetched blob bytes", async () => {
    fetchDocumentPreviewBlobMock.mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));

    render(<DocumentPdfPreview documentId="doc-1" filename="manual.pdf" />);

    expect(screen.getByText("Loading PDF preview...")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByTitle("Source PDF preview for manual.pdf")).toBeTruthy();
    });
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
  });

  it("shows an explicit error when preview fetch fails", async () => {
    fetchDocumentPreviewBlobMock.mockRejectedValue(new Error("preview down"));

    render(<DocumentPdfPreview documentId="doc-1" filename="manual.pdf" />);

    await waitFor(() => {
      expect(screen.getByText("preview down")).toBeTruthy();
    });
  });

  it("shows unavailable state when preview endpoint returns no content", async () => {
    fetchDocumentPreviewBlobMock.mockResolvedValue(new Blob([], { type: "application/pdf" }));

    render(<DocumentPdfPreview documentId="doc-1" filename="manual.pdf" />);

    await waitFor(() => {
      expect(screen.getByText("Preview is not available for this document yet.")).toBeTruthy();
    });
  });

  it("shows unsupported state when response is not a PDF", async () => {
    fetchDocumentPreviewBlobMock.mockResolvedValue(new Blob(["plain"], { type: "text/plain" }));

    render(<DocumentPdfPreview documentId="doc-1" filename="manual.pdf" />);

    await waitFor(() => {
      expect(screen.getByText("Preview is unsupported for this file type.")).toBeTruthy();
    });
  });

  it("revokes object URLs on document switch and unmount", async () => {
    fetchDocumentPreviewBlobMock
      .mockResolvedValueOnce(new Blob(["%PDF-a"], { type: "application/pdf" }))
      .mockResolvedValueOnce(new Blob(["%PDF-b"], { type: "application/pdf" }));

    const view = render(<DocumentPdfPreview documentId="doc-1" filename="manual.pdf" />);
    await waitFor(() => {
      expect(screen.getByTitle("Source PDF preview for manual.pdf")).toBeTruthy();
    });

    view.rerender(<DocumentPdfPreview documentId="doc-2" filename="appendix.pdf" />);
    await waitFor(() => {
      expect(screen.getByTitle("Source PDF preview for appendix.pdf")).toBeTruthy();
    });

    expect(revokeObjectUrl).toHaveBeenCalled();
    view.unmount();
    expect(revokeObjectUrl.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

/* @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentPreviewPanel } from "@/features/documents/DocumentPreviewPanel";

vi.mock("@/features/documents/DocumentPdfPreview", () => ({
  DocumentPdfPreview: ({ filename }: { filename: string }) => <div>Previewing {filename}</div>,
}));

const documentRow = {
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
};

describe("DocumentPreviewPanel", () => {
  afterEach(() => {
    cleanup();
  });

  it("exposes an accessible preview panel with close actions", () => {
    render(<DocumentPreviewPanel open document={documentRow} onOpenChange={vi.fn()} />);

    expect(screen.getByRole("complementary", { name: "Document preview panel" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Close PDF preview panel" }).length).toBeGreaterThan(0);
  });

  it("uses a 50 percent desktop split width", () => {
    render(<DocumentPreviewPanel open document={documentRow} onOpenChange={vi.fn()} />);

    const panel = screen.getByRole("complementary", { name: "Document preview panel" });
    expect((panel as HTMLElement).style.width).toBe("50%");
  });
});

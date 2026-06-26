/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DocumentLibraryTable } from "@/features/documents/DocumentTable";
import { TooltipProvider } from "@/components/ui/tooltip";

describe("DocumentLibraryTable", () => {
  afterEach(() => {
    cleanup();
  });

  const baseRow = {
    id: "doc-1",
    file_path: "manual.txt",
    filename: "manual.txt",
    content_summary: "Operations manual",
    content_length: 42,
    status: "indexing",
    created_at: "2026-06-03T18:11:00Z",
    updated_at: "2026-06-03T18:11:00Z",
    chunks_count: 2,
    error_msg: null,
    metadata: {},
  };

  function renderTable({
    rowOverrides = {},
    isAdmin = true,
    onPreview: previewSpy = vi.fn(),
    onRetry: retrySpy = vi.fn(),
    onDeleteRow: deleteSpy = vi.fn(),
    statusFilter = "all",
    onStatusFilterChange = vi.fn(),
  }: {
    rowOverrides?: Record<string, unknown>;
    isAdmin?: boolean;
    onPreview?: (...args: unknown[]) => void;
    onRetry?: (...args: unknown[]) => void;
    onDeleteRow?: (...args: unknown[]) => void;
    statusFilter?: "all" | "ready" | "processing" | "failed";
    onStatusFilterChange?: (...args: unknown[]) => void;
  } = {}) {
    const onSortChange = vi.fn();
    render(
      <TooltipProvider>
        <DocumentLibraryTable
          rows={[
            {
              ...baseRow,
              ...rowOverrides,
            },
          ]}
          loading={false}
          error={null}
          isAdmin={isAdmin}
          sort={{ sort_field: "updated_at", sort_direction: "desc" }}
          statusFilter={statusFilter}
          statusCounts={{ ready: 1, uploaded: 1, indexing: 1 }}
          onSortChange={onSortChange}
          onStatusFilterChange={onStatusFilterChange}
          onRetry={retrySpy}
          onDeleteRow={deleteSpy}
          onPreview={previewSpy}
          selectedDomainLabel="fatigue-manuals"
        />
      </TooltipProvider>,
    );
    return { onPreview: previewSpy, onRetry: retrySpy, onDeleteRow: deleteSpy, onSortChange };
  }

  it("renders exactly four visible headers", () => {
    renderTable();
    expect(screen.getByRole("button", { name: /sort by name/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /modified sorted descending/i })).toBeTruthy();
    expect(screen.getByText("Size")).toBeTruthy();
    expect(screen.getByRole("button", { name: /filter by status/i })).toBeTruthy();
    expect(screen.queryByText("Summary")).toBeNull();
    expect(screen.queryByText("Chunks")).toBeNull();
    expect(screen.queryByText("Actions")).toBeNull();
    expect(screen.queryByText("Created")).toBeNull();
    expect(screen.queryByText("Updated")).toBeNull();
  });

  it("shows compact row content without hover titles", () => {
    renderTable({
      rowOverrides: {
        file_path: "/docs/ontario_wheelchair_ramp_findings_1pg.pdf",
        filename: "ontario_wheelchair_ramp_findings_1pg.pdf",
        content_length: 379904,
        updated_at: "2026-06-14T12:00:00Z",
      },
    });

    expect(screen.getByText("/docs/ontario_wheelchair_ramp_findings_1pg.pdf")).toBeTruthy();
    const nameCell = screen.getByText("/docs/ontario_wheelchair_ramp_findings_1pg.pdf");
    expect(nameCell.getAttribute("title")).toBeNull();
    const modifiedCell = screen.getByText("Jun 14");
    expect(modifiedCell.getAttribute("title")).toBeNull();
    expect(screen.getByText("371 KB")).toBeTruthy();
    expect(screen.queryByText(baseRow.id)).toBeNull();
    expect(screen.queryByText(baseRow.content_summary)).toBeNull();
  });

  it("opens preview on row click and Enter/Space for previewable rows", () => {
    const { onPreview } = renderTable({
      rowOverrides: {
        status: "ready",
        file_path: "docs/manual.pdf",
        filename: "manual.pdf",
        content_type: "application/pdf",
      },
    });

    const row = screen.getByRole("row", { name: /manual\.pdf/i });
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: "Enter" });
    fireEvent.keyDown(row, { key: " " });
    expect(onPreview).toHaveBeenCalledTimes(3);
  });

  it("does not open preview from menu trigger, retry, or sort", async () => {
    const { onPreview, onRetry, onSortChange } = renderTable({
      rowOverrides: {
        status: "failed",
        processing: {
          stage: "failed",
          message: "Safe parser failure message",
          lifecycle_state: "failed",
          lightrag_started: false,
          can_retry: true,
          can_cancel: false,
          is_stale: false,
          operation_status: "failed",
          updated_at: "2026-06-03T18:11:00Z",
        },
      },
    });

    const menuTrigger = screen.getByRole("button", { name: /actions for manual\.txt/i });
    fireEvent.pointerDown(menuTrigger);
    expect(onPreview).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole("menuitem", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledWith("doc-1");
    expect(onPreview).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: /sort by name/i }));
    expect(onSortChange).toHaveBeenCalledTimes(1);
    expect(onPreview).not.toHaveBeenCalled();
  });

  it("does not open preview from delete action", async () => {
    const { onPreview, onDeleteRow } = renderTable({
      rowOverrides: {
        status: "failed",
        processing: {
          stage: "failed",
          message: "Safe parser failure message",
          lifecycle_state: "failed",
          lightrag_started: false,
          can_retry: false,
          can_cancel: false,
          is_stale: false,
          operation_status: "failed",
          updated_at: "2026-06-03T18:11:00Z",
        },
      },
    });

    const menuTrigger = screen.getByRole("button", { name: /actions for manual\.txt/i });
    fireEvent.pointerDown(menuTrigger);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(onDeleteRow).toHaveBeenCalledWith("doc-1");
    expect(onPreview).not.toHaveBeenCalled();
  });

  it("uses shared status badge copy without inline diagnostics", () => {
    renderTable({
      rowOverrides: {
        processing: {
          stage: "poll_remote_indexing",
          message: "Waiting for LightRAG indexing",
          lifecycle_state: "remote_indexing",
          lightrag_started: true,
          can_retry: false,
          can_cancel: false,
          is_stale: false,
          operation_status: "running",
          updated_at: "2026-06-03T18:11:00Z",
        },
      },
    });

    expect(screen.getByText("waiting on LightRAG")).toBeTruthy();
    expect(screen.queryByText("stage poll_remote_indexing")).toBeNull();
    expect(screen.queryByText("remote indexing")).toBeNull();
  });

  it("does not render row selection checkboxes", () => {
    renderTable({ isAdmin: true });

    expect(screen.queryByRole("checkbox", { name: "Select all documents" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Select manual.txt" })).toBeNull();
  });

  it("does not preview for non-previewable rows", () => {
    const onPreview = vi.fn();
    render(
      <TooltipProvider>
        <DocumentLibraryTable
          rows={[
            {
              ...baseRow,
              id: "doc-unready",
              status: "indexing",
              filename: "manual.pdf",
              file_path: "manual.pdf",
              content_type: "application/pdf",
            },
            {
              ...baseRow,
              id: "doc-text",
              status: "ready",
              filename: "notes.txt",
              file_path: "notes.txt",
              content_type: "text/plain",
            },
          ]}
          loading={false}
          error={null}
          isAdmin={false}
          sort={{ sort_field: "updated_at", sort_direction: "desc" }}
          statusFilter="all"
          statusCounts={{}}
          onSortChange={vi.fn()}
          onStatusFilterChange={vi.fn()}
          onRetry={vi.fn()}
          onPreview={onPreview}
        />
      </TooltipProvider>,
    );

    const dataRows = screen.getAllByRole("row").slice(1);
    fireEvent.click(dataRows[0]);
    fireEvent.keyDown(dataRows[0], { key: "Enter" });
    fireEvent.click(dataRows[1]);
    fireEvent.keyDown(dataRows[1], { key: "Enter" });
    expect(onPreview).not.toHaveBeenCalled();
  });

  it("changes status filter from status column menu", async () => {
    const onStatusFilterChange = vi.fn();
    renderTable({ onStatusFilterChange });

    fireEvent.pointerDown(screen.getByRole("button", { name: /filter by status/i }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: /Ready/i }));

    expect(onStatusFilterChange).toHaveBeenCalledWith("ready");
  });

  it("retains table header and status filter when no rows are returned", () => {
    render(
      <TooltipProvider>
        <DocumentLibraryTable
          rows={[]}
          loading={false}
          error={null}
          isAdmin
          sort={{ sort_field: "updated_at", sort_direction: "desc" }}
          statusFilter="failed"
          statusCounts={{ failed: 0 }}
          onSortChange={vi.fn()}
          onStatusFilterChange={vi.fn()}
          onRetry={vi.fn()}
          onPreview={vi.fn()}
          selectedDomainLabel="fatigue-manuals"
        />
      </TooltipProvider>,
    );

    expect(screen.getByRole("button", { name: /sort by name/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /modified sorted descending/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /filter by status/i })).toBeTruthy();
    expect(screen.queryByText(/no documents for this lightrag domain/i)).toBeNull();
    expect(screen.queryAllByRole("row")).toHaveLength(1);
  });
});

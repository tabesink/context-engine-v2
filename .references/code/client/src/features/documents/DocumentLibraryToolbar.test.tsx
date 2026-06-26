/* @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DocumentLibraryDomainBar,
  DocumentLibraryHeaderActions,
} from "@/features/documents/DocumentLibraryToolbar";

vi.mock("@/components/lightrag/LightRagDomainSelector", () => ({
  LightRagDomainSelector: () => <div data-testid="domain-selector">domain selector</div>,
}));

describe("DocumentLibraryHeaderActions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("debounces query changes before notifying the route", async () => {
    const onQueryChange = vi.fn();

    render(
      <DocumentLibraryHeaderActions
        query=""
        isAdmin
        uploadDisabled={false}
        onQueryChange={onQueryChange}
        onUpload={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByRole("textbox", { name: "Search documents" }), {
      target: { value: "manual" },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(onQueryChange).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(80);
    });
    expect(onQueryChange).toHaveBeenCalledTimes(1);
    expect(onQueryChange).toHaveBeenCalledWith("manual");
  });

  it("shows admin new button without bulk selection controls", () => {
    render(
      <DocumentLibraryHeaderActions
        query=""
        isAdmin
        uploadDisabled={false}
        onQueryChange={vi.fn()}
        onUpload={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
    expect(screen.queryByRole("button", { name: /delete selected/i })).toBeNull();
    expect(screen.getByRole("button", { name: /^new$/i })).toBeDefined();
  });

  it("triggers upload handler on new button click", () => {
    const onUpload = vi.fn();
    render(
      <DocumentLibraryHeaderActions
        query=""
        isAdmin
        uploadDisabled={false}
        onQueryChange={vi.fn()}
        onUpload={onUpload}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^new$/i }));
    expect(onUpload).toHaveBeenCalledTimes(1);
  });

  it("uses reference-style pill search and primary action", () => {
    render(
      <DocumentLibraryHeaderActions
        query=""
        isAdmin
        uploadDisabled={false}
        onQueryChange={vi.fn()}
        onUpload={vi.fn()}
      />,
    );

    const searchInput = screen.getByRole("textbox", { name: "Search documents" });
    expect(searchInput.className).toContain("rounded-full");
    expect(screen.getByRole("button", { name: /^new$/i }).className).toContain("rounded-full");
  });
});

describe("DocumentLibraryDomainBar", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("renders the domain selector and search controls in one row", () => {
    render(
      <DocumentLibraryDomainBar
        query=""
        isAdmin
        uploadDisabled={false}
        onQueryChange={vi.fn()}
        onUpload={vi.fn()}
      />,
    );
    expect(screen.getByTestId("domain-selector")).toBeDefined();
    expect(screen.getByRole("region", { name: "Document library controls" })).toBeDefined();
    expect(screen.getByRole("textbox", { name: "Search documents" })).toBeDefined();
    expect(screen.getByRole("button", { name: /^new$/i })).toBeDefined();
  });

  it("debounces query changes before notifying the route", async () => {
    const onQueryChange = vi.fn();

    render(
      <DocumentLibraryDomainBar
        query=""
        isAdmin
        uploadDisabled={false}
        onQueryChange={onQueryChange}
        onUpload={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByRole("textbox", { name: "Search documents" }), {
      target: { value: "manual" },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(onQueryChange).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(80);
    });
    expect(onQueryChange).toHaveBeenCalledTimes(1);
    expect(onQueryChange).toHaveBeenCalledWith("manual");
  });
});

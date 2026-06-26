/* @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DocumentStatusBadge } from "@/features/documents/DocumentStatusBadge";

describe("DocumentStatusBadge", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders accessible status text", () => {
    render(<DocumentStatusBadge status="ready" label="ready" />);
    expect(screen.getByText("ready")).toBeTruthy();
  });

  it("does not render diagnostic detail in default DOM content", () => {
    render(
      <DocumentStatusBadge
        status="processing"
        label="processing"
        detail="Remote indexing status may be stale."
      />,
    );

    expect(screen.getByText("processing")).toBeTruthy();
    expect(screen.queryByText("Remote indexing status may be stale.")).toBeNull();
  });

  it("includes diagnostic detail in the accessible label without hover content", () => {
    render(
      <DocumentStatusBadge
        status="processing"
        label="processing"
        detail="Remote indexing status may be stale."
      />,
    );

    expect(screen.getByLabelText("processing. Remote indexing status may be stale.")).toBeTruthy();
  });

  it("renders progress bar only for valid 0-100 values", () => {
    const { rerender } = render(<DocumentStatusBadge status="processing" label="processing" progress={50} />);
    expect(screen.getByRole("progressbar")).toBeTruthy();

    rerender(<DocumentStatusBadge status="processing" label="processing" progress={110} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

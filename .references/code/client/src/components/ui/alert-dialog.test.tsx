/* @vitest-environment jsdom */

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

afterEach(() => {
  cleanup();
});

function DestructiveConfirmation({
  open = true,
  onOpenChange = () => undefined,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete domain?</AlertDialogTitle>
          <AlertDialogDescription>
            This removes the LightRAG Domain from the Control Plane.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive">Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

describe("AlertDialog", () => {
  it("renders an accessible alert dialog with title and description", () => {
    render(<DestructiveConfirmation />);

    const dialog = screen.getByRole("alertdialog", {
      name: "Delete domain?",
      description: "This removes the LightRAG Domain from the Control Plane.",
    });

    expect(dialog).toBeTruthy();
  });

  it("calls onOpenChange when cancel or Escape closes the dialog", async () => {
    const onOpenChange = vi.fn();
    render(<DestructiveConfirmation onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    fireEvent.keyDown(document, { key: "Escape", code: "Escape" });

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });
});

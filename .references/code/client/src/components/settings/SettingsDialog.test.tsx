/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsDialog } from "@/components/settings/SettingsDialog";
import {
  openSettingsDialog,
  setSettingsDialogOpen,
  setSettingsDialogRoute,
} from "@/stores/settings-dialog-store";

vi.mock("@/components/settings/panels/AccountSettingsPanel", () => ({
  AccountSettingsPanel: () => <div>Account panel content</div>,
}));

vi.mock("@/components/settings/panels/GeneralSettingsPanel", () => ({
  GeneralSettingsPanel: () => <div>General panel content</div>,
}));

vi.mock("@/components/settings/panels/KnowledgeGraphSettingsPanel", () => ({
  KnowledgeGraphSettingsPanel: () => <div>Knowledge graph panel content</div>,
}));

vi.mock("@/components/settings/panels/AIModelSettingsPanel", () => ({
  AIModelSettingsPanel: () => <div>Providers panel content</div>,
}));

vi.mock("@/components/settings/panels/DocumentParsingSettingsPanel", () => ({
  DocumentParsingSettingsPanel: () => <div>Document parsing panel content</div>,
}));

vi.mock("@/components/ui/scroll-area", () => ({
  ScrollArea: ({ children, className }: { children: unknown; className?: string }) => (
    <div className={className}>{children}</div>
  ),
}));

const authState = vi.hoisted(() => ({
  role: "admin" as "admin" | "user",
}));

vi.mock("@/stores/auth-store", () => ({
  selectIsAdmin: (state: { user: { role: string } | null }) => state.user?.role === "admin",
  useAuthStore: <T,>(selector: (state: { user: { role: string } | null }) => T) =>
    selector({ user: { role: authState.role } }),
}));

afterEach(() => {
  cleanup();
});

describe("SettingsDialog", () => {
  beforeEach(() => {
    authState.role = "admin";
    setSettingsDialogRoute("general");
    setSettingsDialogOpen(false);
  });

  it("renders an accessible settings dialog and switches sections through navigation", async () => {
    openSettingsDialog("general");
    render(<SettingsDialog />);

    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
    expect(screen.getByLabelText("Settings navigation")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Settings content" })).toBeTruthy();
    expect(screen.getByText("General panel content")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Users" }));

    expect(screen.getByText("Account panel content")).toBeTruthy();
  });

  it("closes through the top-right close affordance", async () => {
    openSettingsDialog("general");
    render(<SettingsDialog />);

    await userEvent.click(screen.getByRole("button", { name: "Close settings" }));

    expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
  });

  it("closes when Escape is pressed", async () => {
    openSettingsDialog("general");
    render(<SettingsDialog />);

    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape", code: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
    });
  });

  it("restores focus to the previously focused element after closing", async () => {
    render(
      <>
        <button type="button">Open settings trigger</button>
        <SettingsDialog />
      </>,
    );
    const trigger = screen.getByRole("button", { name: "Open settings trigger" });
    trigger.focus();

    openSettingsDialog("general");
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
    });

    fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it("exposes a keyboard-reachable close action in the dialog action lane", async () => {
    openSettingsDialog("general");
    render(<SettingsDialog />);

    const closeButton = screen.getByRole("button", { name: "Close settings" });
    closeButton.focus();

    expect(document.activeElement).toBe(closeButton);
  });

  it("hides admin-only provider routes from non-admin users", () => {
    authState.role = "user";
    openSettingsDialog("general");
    render(<SettingsDialog />);

    expect(screen.queryByRole("button", { name: "Model Provider" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Document Parser" })).toBeNull();
    expect(screen.getByRole("button", { name: "General" })).toBeTruthy();
  });

  it("falls back to the first allowed route when a forbidden route is selected", async () => {
    authState.role = "user";
    setSettingsDialogRoute("provider");
    openSettingsDialog("provider");
    render(<SettingsDialog />);

    await waitFor(() => {
      expect(screen.getByText("General panel content")).toBeTruthy();
    });
    expect(screen.queryByText("Providers panel content")).toBeNull();
  });

  it("renders provider panel full-bleed without a duplicate shell heading", () => {
    openSettingsDialog("provider");
    render(<SettingsDialog />);

    expect(screen.getByText("Providers panel content")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Model Provider" })).toBeNull();
  });

  it("renders document parsing panel full-bleed without a duplicate shell heading", () => {
    openSettingsDialog("document-parsing");
    render(<SettingsDialog />);

    expect(screen.getByText("Document parsing panel content")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Document Parser" })).toBeNull();
  });
});

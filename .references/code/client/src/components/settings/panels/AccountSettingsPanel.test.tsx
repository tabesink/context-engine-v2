/* @vitest-environment jsdom */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AccountSettingsPanel } from "@/components/settings/panels/AccountSettingsPanel";

const { usersApiMock } = vi.hoisted(() => ({
  usersApiMock: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    resetPassword: vi.fn(),
    remove: vi.fn(),
  },
}));

vi.mock("@/lib/api/users", () => ({
  usersApi: usersApiMock,
}));

vi.mock("@/stores/auth-store", () => ({
  selectIsAdmin: (state: { user: { role: string } | null }) => state.user?.role === "admin",
  useAuthStore: <T,>(selector: (state: { user: { id: number; username: string; role: string } | null; status: string }) => T) =>
    selector({
      user: { id: 1, username: "admin", role: "admin" },
      status: "authenticated",
    }),
}));

describe("AccountSettingsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usersApiMock.list.mockResolvedValue([
      {
        id: 1,
        username: "admin",
        role: "admin",
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: 2,
        username: "operator",
        role: "user",
        created_at: "2026-01-02T00:00:00Z",
      },
    ]);
    usersApiMock.remove.mockResolvedValue(undefined);
  });

  it("confirms destructive user deletion with an alert dialog before removing the user", async () => {
    render(<AccountSettingsPanel embedded />);

    await screen.findByText("operator");
    await userEvent.click(screen.getAllByRole("button", { name: "Actions" })[1]);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete user" }));

    expect(screen.getByRole("alertdialog", { name: "Delete user" })).toBeTruthy();
    expect(screen.getByText(/Permanently remove "operator"/)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Delete user" }));

    await waitFor(() => {
      expect(usersApiMock.remove).toHaveBeenCalledWith(2);
    });
  });
});

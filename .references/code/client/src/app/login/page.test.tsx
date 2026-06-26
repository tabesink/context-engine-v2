/* @vitest-environment jsdom */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import LoginPage from "@/app/login/page";

const { replaceMock, loginMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  loginMock: vi.fn(),
}));

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { alt = "" } = props;
    return <span aria-label={String(alt)} role="img" />;
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: () => loginMock,
}));

describe("LoginPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loginMock.mockResolvedValue(undefined);
  });

  it("submits trimmed credentials and redirects to chat after login", async () => {
    render(<LoginPage />);

    const username = screen.getByLabelText("Username");
    await userEvent.clear(username);
    await userEvent.type(username, "  operator  ");
    await userEvent.type(screen.getByLabelText("Password"), "password123");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(loginMock).toHaveBeenCalledWith("operator", "password123");
      expect(replaceMock).toHaveBeenCalledWith("/chat");
    });
  });
});

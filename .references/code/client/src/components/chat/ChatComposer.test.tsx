/* @vitest-environment jsdom */

import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatComposer } from "@/components/chat/ChatComposer";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

vi.mock("@/stores/auth-store", () => ({
  selectIsAdmin: (state: { isAdmin: boolean }) => state.isAdmin,
  useAuthStore: <T,>(selector: (state: { isAdmin: boolean }) => T) => selector({ isAdmin: false }),
}));

afterEach(() => {
  cleanup();
});

describe("ChatComposer", () => {
  it("submits trimmed messages from the shadcn textarea without changing chat semantics", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <ChatComposer
        onSubmit={onSubmit}
        lightragDomains={[]}
        selectedDomainId={null}
        onDomainChange={vi.fn()}
      />,
    );

    const messageBox = screen.getByRole("textbox", { name: "Message" });
    expect(messageBox.getAttribute("data-slot")).toBe("textarea");

    await user.type(messageBox, "  summarize this domain  {Enter}");

    expect(onSubmit).toHaveBeenCalledWith("summarize this domain");
    expect((messageBox as HTMLTextAreaElement).value).toBe("");
  });

  it("keeps Shift+Enter as a multiline composer action", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <ChatComposer
        onSubmit={onSubmit}
        lightragDomains={[]}
        selectedDomainId={null}
        onDomainChange={vi.fn()}
      />,
    );

    const messageBox = screen.getByRole("textbox", { name: "Message" });
    await user.type(messageBox, "first line{Shift>}{Enter}{/Shift}second line");

    expect(onSubmit).not.toHaveBeenCalled();
    expect((messageBox as HTMLTextAreaElement).value).toBe("first line\nsecond line");
  });

  it("keeps the typed message when submit asks to preserve input", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(false);

    render(
      <ChatComposer
        onSubmit={onSubmit}
        lightragDomains={[]}
        selectedDomainId={null}
        onDomainChange={vi.fn()}
      />,
    );

    const messageBox = screen.getByRole("textbox", { name: "Message" });
    await user.type(messageBox, "keep this text{Enter}");

    expect(onSubmit).toHaveBeenCalledWith("keep this text");
    expect((messageBox as HTMLTextAreaElement).value).toBe("keep this text");
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppPageFrame } from "@/components/layout/AppPageFrame";

let pathname = "/documents";

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
}));

vi.mock("@/components/layout/AppSideRail", () => ({
  AppSideRail: () => <aside aria-label="Mock side rail" />,
}));

describe("AppPageFrame", () => {
  beforeEach(() => {
    pathname = "/documents";
  });

  it("renders the shared route header hierarchy when provided", () => {
    const markup = renderToStaticMarkup(
      <AppPageFrame eyebrow="admin" title="Account settings" description="Manage users.">
        <div>Panel content</div>
      </AppPageFrame>,
    );

    expect(markup).toContain("<header");
    expect(markup).toContain("admin");
    expect(markup).toContain("Account settings");
    expect(markup).toContain("Manage users.");
    expect(markup).toContain("Panel content");
  });

  it("hides the application side rail on settings routes", () => {
    pathname = "/settings/users";

    const markup = renderToStaticMarkup(
      <AppPageFrame>
        <div>Settings content</div>
      </AppPageFrame>,
    );

    expect(markup).not.toContain('aria-label="Mock side rail"');
    expect(markup).toContain("Settings content");
  });
});

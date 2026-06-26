import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  ROUTE_PAGE_CONTENT_FILL_CLASS,
  ROUTE_PAGE_CONTENT_SCROLL_CLASS,
  ROUTE_PAGE_MAIN_CLASS,
  ROUTE_PAGE_SECTION_FILL_CLASS,
  ROUTE_PAGE_SECTION_SCROLL_CLASS,
  RoutePageShell,
} from "@/components/layout/route-page-chrome";

vi.mock("@/components/lightrag/LightRagDomainSelector", () => ({
  LightRagDomainSelector: () => <div data-testid="domain-selector">domain selector</div>,
}));

describe("RoutePageShell", () => {
  it("renders the canonical scroll route hierarchy for Library-style pages", () => {
    const markup = renderToStaticMarkup(
      <RoutePageShell
        headingId="document-library-heading"
        title="Library"
        controlsAriaLabel="Document library controls"
        trailing={<div data-testid="trailing">actions</div>}
      >
        <div>Table content</div>
      </RoutePageShell>,
    );

    expect(markup).toContain(`<main class="${ROUTE_PAGE_MAIN_CLASS}">`);
    expect(markup).toContain(`class="${ROUTE_PAGE_SECTION_SCROLL_CLASS}"`);
    expect(markup).toContain('aria-labelledby="document-library-heading"');
    expect(markup).toContain('id="document-library-heading"');
    expect(markup).toContain("Library");
    expect(markup).toContain(`class="${ROUTE_PAGE_CONTENT_SCROLL_CLASS}"`);
    expect(markup).toContain("Table content");
    expect(markup).toContain('data-testid="domain-selector"');
    expect(markup).toContain('data-testid="trailing"');
  });

  it("renders the same outer hierarchy with fill layout for canvas routes", () => {
    const scrollMarkup = renderToStaticMarkup(
      <RoutePageShell headingId="route-heading" title="Library" controlsAriaLabel="Library controls">
        <div>scroll</div>
      </RoutePageShell>,
    );
    const fillMarkup = renderToStaticMarkup(
      <RoutePageShell
        headingId="route-heading"
        title="Knowledge Graph"
        controlsAriaLabel="Knowledge Graph controls"
        contentLayout="fill"
      >
        <div>canvas</div>
      </RoutePageShell>,
    );

    const scrollMain = scrollMarkup.match(/<main class="[^"]+">/)?.[0];
    const fillMain = fillMarkup.match(/<main class="[^"]+">/)?.[0];
    expect(scrollMain).toBe(fillMain);

    expect(fillMarkup).toContain(`class="${ROUTE_PAGE_SECTION_FILL_CLASS}"`);
    expect(fillMarkup).toContain(`class="${ROUTE_PAGE_CONTENT_FILL_CLASS}"`);
    expect(fillMarkup).toContain("canvas");
  });

  it("renders after-slot siblings inside main", () => {
    const markup = renderToStaticMarkup(
      <RoutePageShell
        headingId="route-heading"
        title="Library"
        controlsAriaLabel="Library controls"
        after={<div data-testid="after-slot">dialog</div>}
      >
        <div>content</div>
      </RoutePageShell>,
    );

    expect(markup.indexOf("content")).toBeLessThan(markup.indexOf('data-testid="after-slot"'));
    expect(markup).toContain('data-testid="after-slot"');
  });
});

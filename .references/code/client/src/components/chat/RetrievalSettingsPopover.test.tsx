/* @vitest-environment jsdom */

import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { RetrievalSettingsPopover } from "@/components/chat/RetrievalSettingsPopover";

afterEach(() => {
  cleanup();
});

beforeAll(() => {
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
});

describe("RetrievalSettingsPopover", () => {
  it("shows read-only server retrieval policy copy without editable retrieval controls", async () => {
    render(
      <RetrievalSettingsPopover
        lightragDomains={[
          {
            domain_id: "domain-1",
            workspace: "Manuals",
            port: 9621,
            service: "lightrag-manuals",
            base_url: "http://localhost:9621",
            available: true,
          },
        ]}
        selectedDomainId="domain-1"
        onDomainChange={vi.fn()}
      />,
    );

    expect(screen.getByText(/retrieval policy is owned by the server/i)).toBeTruthy();
    expect(screen.getByText(/server-owned and read-only/i)).toBeTruthy();
    expect(screen.getByText("LightRAG Domain")).toBeTruthy();
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByText("Retrieval Mode")).toBeNull();
    expect(screen.queryByText("Top K Results")).toBeNull();
    expect(screen.queryByText("Knowledge Graph")).toBeNull();
    expect(screen.queryByText("Advanced Retrieval")).toBeNull();
  });

  it("lets users select an available LightRAG Domain", async () => {
    const onDomainChange = vi.fn();

    render(
      <RetrievalSettingsPopover
        lightragDomains={[
          {
            domain_id: "domain-1",
            workspace: "Manuals",
            port: 9621,
            service: "lightrag-manuals",
            base_url: "http://localhost:9621",
            available: true,
          },
          {
            domain_id: "domain-2",
            workspace: "Operations",
            port: 9622,
            service: "lightrag-operations",
            base_url: "http://localhost:9622",
            available: true,
          },
          {
            domain_id: "domain-3",
            workspace: "Archived",
            port: 9623,
            service: "lightrag-archived",
            base_url: "http://localhost:9623",
            available: false,
          },
        ]}
        selectedDomainId="domain-1"
        onDomainChange={onDomainChange}
      />,
    );

    const combobox = screen.getByRole("combobox", { name: "LightRAG Domain" });
    fireEvent.keyDown(combobox, { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: "Manuals" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Operations" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Archived" })).toBeNull();

    fireEvent.click(screen.getByRole("option", { name: "Operations" }));
    expect(onDomainChange).toHaveBeenCalledWith("domain-2");
  });
});

/* @vitest-environment jsdom */

import * as React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  SessionContextNavigation,
} from "@/components/chat/SessionContextNavigation";
import {
  setSessionContextFilter,
  type SessionContextEntry,
  type SessionContextLedger,
} from "@/lib/session-context-ledger";

describe("SessionContextNavigation", () => {
  it("filters entries for All, This answer, and Pinned", async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();
    const Harness = () => {
      const [ledger, setLedger] = React.useState<SessionContextLedger>(buildLedgerFixture());
      return (
        <SessionContextNavigation
          ledger={ledger}
          selectedEntryKey={undefined}
          activeAssistantMessageId="assistant-2"
          onFilterChange={(filter) => {
            onFilterChange(filter);
            setLedger((current) => setSessionContextFilter(current, filter));
          }}
        />
      );
    };

    render(<Harness />);

    expect(screen.getByText("Earlier in session")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "This answer" }));
    expect(onFilterChange).toHaveBeenCalledWith("this-answer");
    expect(screen.queryByText("Earlier in session")).toBeNull();
    expect(screen.getByText("Pump overview")).toBeTruthy();
    expect(screen.queryByText("Table - Page 5")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Pinned" }));
    expect(onFilterChange).toHaveBeenCalledWith("pinned");
    expect(screen.getByText("Table - Page 5")).toBeTruthy();
    expect(screen.queryByText("Pump overview")).toBeNull();
  });

  it("emits selected entry and pin events", async () => {
    const user = userEvent.setup();
    const onEntrySelect = vi.fn();
    const onPinToggle = vi.fn();

    render(
      <SessionContextNavigation
        ledger={buildLedgerFixture()}
        selectedEntryKey={undefined}
        activeAssistantMessageId="assistant-2"
        onEntrySelect={onEntrySelect}
        onPinToggle={onPinToggle}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Pump overview/i }));
    expect(onEntrySelect).toHaveBeenCalledWith(expect.objectContaining({ key: "entry-text" }));

    await user.click(screen.getAllByLabelText("Pin source")[0]!);
    expect(onPinToggle).toHaveBeenCalledWith("entry-figure", true);
  });
});

function buildLedgerFixture(): SessionContextLedger {
  const now = Date.now();
  const entries: Record<string, SessionContextEntry> = {
    "entry-text": {
      key: "entry-text",
      domainId: "domain-a",
      locator: {
        kind: "chunk",
        document_id: "doc-1",
        chunk_id: "chunk-1",
        workspace_node_id: "chunk:doc-1:chunk-1",
      },
      kind: "text",
      title: "Pump overview",
      snippet: "Operating pressure limits and startup guidance.",
      firstSeenAt: now - 2000,
      lastSeenAt: now - 1000,
      firstSeenTurnId: "assistant-2",
      seenInTurnIds: ["assistant-2"],
      hitCount: 2,
      bestScore: 0.91,
      pinned: false,
      relatedEvidenceIds: ["evidence-1"],
      relatedAssetIds: [],
    },
    "entry-figure": {
      key: "entry-figure",
      domainId: "domain-a",
      locator: {
        kind: "asset",
        document_id: "doc-1",
        asset_id: "figure-1",
        workspace_node_id: "asset:doc-1:figure-1",
      },
      kind: "figure",
      title: "Figure - Page 4",
      snippet: "Flow control reference diagram.",
      firstSeenAt: now - 1800,
      lastSeenAt: now - 900,
      firstSeenTurnId: "assistant-2",
      seenInTurnIds: ["assistant-2"],
      hitCount: 1,
      bestScore: null,
      pinned: false,
      relatedEvidenceIds: ["evidence-1"],
      relatedAssetIds: ["figure-1"],
    },
    "entry-table": {
      key: "entry-table",
      domainId: "domain-a",
      locator: {
        kind: "asset",
        document_id: "doc-1",
        asset_id: "table-1",
        workspace_node_id: "asset:doc-1:table-1",
      },
      kind: "table",
      title: "Table - Page 5",
      snippet: "Torque ranges by model.",
      firstSeenAt: now - 4000,
      lastSeenAt: now - 3000,
      firstSeenTurnId: "assistant-1",
      seenInTurnIds: ["assistant-1"],
      hitCount: 1,
      bestScore: null,
      pinned: true,
      relatedEvidenceIds: ["evidence-2"],
      relatedAssetIds: ["table-1"],
    },
  };

  return {
    domainId: "domain-a",
    frames: [],
    entries,
    filter: "all",
    selectedEntryKey: undefined,
    activeAssistantMessageId: "assistant-2",
    trimmedUnpinnedCount: 0,
  };
}

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SidePanel } from "@/components/chat/SidePanel";
import { SourceInspectorPane } from "@/components/chat/SourceInspectorPane";
import {
  createEmptySessionContextLedger,
  type SessionContextEntry,
  type SessionContextLedger,
} from "@/lib/session-context-ledger";
import type { PipelineProgressEvent, SourceNavigatorState } from "@/types/chat";

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { alt = "", src = "" } = props;
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt={String(alt)} src={String(src)} />;
  },
}));

describe("Source inspector pane", () => {
  it("renders secondary source-context figures instead of dropping them", () => {
    const sourceNavigator: SourceNavigatorState = {
      loading: false,
      selectedNodeId: "chunk:doc-1:chunk-1",
      context: {
        node_id: "chunk:doc-1:chunk-1",
        kind: "chunk",
        title: "Pump overview",
        domain_id: "manuals",
        breadcrumb: [],
        document: {
          document_id: "doc-1",
          title: "Manual",
        },
        text: "Exact source text",
        assets: [
          {
            asset_id: "fig-1",
            document_id: "doc-1",
            asset_type: "figure",
            title: "Primary diagram",
            caption: "Primary diagram",
            url: "/documents/doc-1/assets/fig-1",
            thumbnail_url: "/documents/doc-1/assets/fig-1/thumbnail",
            mime_type: "image/png",
            metadata: {},
          },
          {
            asset_id: "fig-2",
            document_id: "doc-1",
            asset_type: "figure",
            title: "Secondary diagram",
            caption: "Secondary diagram",
            url: "/documents/doc-1/assets/fig-2",
            thumbnail_url: "/documents/doc-1/assets/fig-2/thumbnail",
            mime_type: "image/png",
            metadata: {},
          },
        ],
        metadata: {},
      },
    };

    const markup = renderToStaticMarkup(
      <SourceInspectorPane sourceNavigator={sourceNavigator} />,
    );

    expect(markup).toContain("Primary diagram");
    expect(markup).toContain("Secondary diagram");
  });

  it("strips inline data-image markdown from inspector text and keeps structured assets", () => {
    const sourceNavigator: SourceNavigatorState = {
      loading: false,
      selectedNodeId: "chunk:doc-1:chunk-1",
      context: {
        node_id: "chunk:doc-1:chunk-1",
        kind: "chunk",
        title: "Pump overview",
        domain_id: "manuals",
        breadcrumb: [],
        document: {
          document_id: "doc-1",
          title: "Manual",
        },
        text: "Source line before image.\n\n![Image](data:image/png;base64,abcdef)\n\nSource line after image.",
        assets: [
          {
            asset_id: "fig-1",
            document_id: "doc-1",
            asset_type: "figure",
            title: "Primary diagram",
            caption: "Primary diagram",
            url: "/documents/doc-1/assets/fig-1",
            thumbnail_url: "/documents/doc-1/assets/fig-1/thumbnail",
            mime_type: "image/png",
            metadata: {},
          },
        ],
        metadata: {},
      },
    };

    const markup = renderToStaticMarkup(
      <SourceInspectorPane sourceNavigator={sourceNavigator} />,
    );

    expect(markup).toContain("Source line before image.");
    expect(markup).toContain("Source line after image.");
    expect(markup).toContain("Primary diagram");
    expect(markup).not.toContain("data:image/png;base64");
  });
});

describe("Side panel layout", () => {
  it("renders text, figure, and table rows from the session ledger", () => {
    const ledger = buildLedgerFixture();
    const sourceNavigator: SourceNavigatorState = {
      loading: true,
      selectedNodeId: "chunk:doc-1:chunk-1",
    };

    const markup = renderToStaticMarkup(
      <SidePanel
        open
        onOpenChange={() => undefined}
        ledger={ledger}
        selectedEntryKey={undefined}
        activeAssistantMessageId="assistant-2"
        sourceNavigator={sourceNavigator}
      />,
    );

    expect(markup).toContain("Pump overview");
    expect(markup).toContain("Figure - Page 4");
    expect(markup).toContain("Table - Page 5");
    expect(markup).toContain("This answer");
    expect(markup).toContain("Earlier in session");
  });

  it("surfaces retrieval summary and pipeline progress in the inspector pane", () => {
    const progressItems: PipelineProgressEvent[] = [
      {
        event: "progress",
        assistant_message_id: "assistant-1",
        step: "retrieve",
        status: "running",
        message: "Retrieving Navigation evidence.",
      },
    ];

    const markup = renderToStaticMarkup(
      <SidePanel
        open
        onOpenChange={() => undefined}
        ledger={createEmptySessionContextLedger("domain-a")}
        sourceNavigator={{ loading: false }}
        retrievalSummary="2 evidence items retrieved."
        progressItems={progressItems}
      />,
    );

    expect(markup).toContain("2 evidence items retrieved.");
    expect(markup).toContain("Retrieving Navigation evidence.");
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

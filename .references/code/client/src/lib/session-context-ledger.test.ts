import { describe, expect, it } from "vitest";

import type { RetrieveResponse } from "@/lib/api/retrieve";
import {
  beginRequestLifecycle,
  clearLedgerForDomain,
  createEmptySessionContextLedger,
  createEmptyRequestLifecycle,
  getFilteredSessionContextEntries,
  isStaleRequestResult,
  mergeRetrievalFrameIntoLedger,
  pinSessionContextEntry,
  setSelectedLedgerEntry,
  setSessionContextFilter,
  toRetrievalFrameSeed,
} from "@/lib/session-context-ledger";

function buildResponse(overrides: Partial<RetrieveResponse> = {}): RetrieveResponse {
  return {
    query: "what changed?",
    mode: "hybrid",
    evidence: [
      {
        evidence_id: "ev-1",
        source: {
          kind: "chunk",
          document_id: "doc-1",
          chunk_id: "chunk-1",
          workspace_node_id: "chunk:doc-1:chunk-1",
        },
        document_id: "doc-1",
        source_engine: "chunks",
        text: "Evidence body one",
        score: 0.7,
        document_title: "Doc One",
        metadata: {},
      },
    ],
    assets: [],
    ...overrides,
  };
}

describe("session context ledger", () => {
  it("merges duplicate source locators in the same domain and increments hit count", () => {
    const ledger = createEmptySessionContextLedger("domain-a");
    const firstFrame = toRetrievalFrameSeed({
      response: buildResponse(),
      domainId: "domain-a",
      frameId: "frame-1",
      assistantMessageId: "assistant-1",
      createdAt: 10,
    });
    const secondFrame = toRetrievalFrameSeed({
      response: buildResponse({
        evidence: [
          {
            ...buildResponse().evidence[0],
            evidence_id: "ev-2",
            text: "Evidence body two",
            score: 0.9,
          },
        ],
      }),
      domainId: "domain-a",
      frameId: "frame-2",
      assistantMessageId: "assistant-2",
      createdAt: 20,
    });

    const mergedOnce = mergeRetrievalFrameIntoLedger({
      ledger,
      frame: firstFrame.frame,
      entries: firstFrame.entries,
    });
    const mergedTwice = mergeRetrievalFrameIntoLedger({
      ledger: mergedOnce,
      frame: secondFrame.frame,
      entries: secondFrame.entries,
    });

    const [entry] = Object.values(mergedTwice.entries);
    expect(Object.keys(mergedTwice.entries)).toHaveLength(1);
    expect(entry.hitCount).toBe(2);
    expect(entry.bestScore).toBe(0.9);
    expect(entry.seenInTurnIds).toEqual(["assistant-1", "assistant-2"]);
    expect(entry.relatedEvidenceIds).toEqual(["ev-1", "ev-2"]);
  });

  it("keeps identical locators separate across domains", () => {
    const domainAFrame = toRetrievalFrameSeed({
      response: buildResponse(),
      domainId: "domain-a",
      frameId: "frame-a",
      assistantMessageId: "assistant-a",
      createdAt: 10,
    });
    const domainBFrame = toRetrievalFrameSeed({
      response: buildResponse(),
      domainId: "domain-b",
      frameId: "frame-b",
      assistantMessageId: "assistant-b",
      createdAt: 12,
    });

    const domainALedger = mergeRetrievalFrameIntoLedger({
      ledger: createEmptySessionContextLedger("domain-a"),
      frame: domainAFrame.frame,
      entries: domainAFrame.entries,
    });
    const domainBLedger = mergeRetrievalFrameIntoLedger({
      ledger: createEmptySessionContextLedger("domain-b"),
      frame: domainBFrame.frame,
      entries: domainBFrame.entries,
    });

    const domainAKey = Object.keys(domainALedger.entries)[0];
    const domainBKey = Object.keys(domainBLedger.entries)[0];
    expect(domainAKey).not.toBe(domainBKey);
  });

  it("filters this-answer by assistant message id without deleting earlier entries", () => {
    const frameOne = toRetrievalFrameSeed({
      response: buildResponse(),
      domainId: "domain-a",
      frameId: "frame-1",
      assistantMessageId: "assistant-1",
      createdAt: 10,
    });
    const frameTwo = toRetrievalFrameSeed({
      response: buildResponse({
        evidence: [
          {
            evidence_id: "ev-2",
            source: {
              kind: "chunk",
              document_id: "doc-2",
              chunk_id: "chunk-9",
              workspace_node_id: "chunk:doc-2:chunk-9",
            },
            document_id: "doc-2",
            source_engine: "chunks",
            text: "Different chunk",
            score: 0.6,
            document_title: "Doc Two",
            metadata: {},
          },
        ],
      }),
      domainId: "domain-a",
      frameId: "frame-2",
      assistantMessageId: "assistant-2",
      createdAt: 20,
    });

    const ledger = mergeRetrievalFrameIntoLedger({
      ledger: mergeRetrievalFrameIntoLedger({
        ledger: createEmptySessionContextLedger("domain-a"),
        frame: frameOne.frame,
        entries: frameOne.entries,
      }),
      frame: frameTwo.frame,
      entries: frameTwo.entries,
    });
    const filteredLedger = setSessionContextFilter(ledger, "this-answer");

    expect(Object.values(filteredLedger.entries)).toHaveLength(2);
    expect(getFilteredSessionContextEntries(filteredLedger, "assistant-2")).toHaveLength(1);
    expect(getFilteredSessionContextEntries(filteredLedger, "assistant-2")[0]?.firstSeenTurnId).toBe("assistant-2");
  });

  it("adds figures and tables as first-class entries", () => {
    const seed = toRetrievalFrameSeed({
      response: buildResponse({
        assets: [
          {
            asset_id: "figure-1",
            document_id: "doc-1",
            asset_type: "figure",
            source: {
              kind: "asset",
              document_id: "doc-1",
              asset_id: "figure-1",
              workspace_node_id: "asset:doc-1:figure-1",
            },
            caption: "System diagram",
            page_number: 3,
            url: "/assets/figure-1",
            related_evidence_ids: ["ev-1"],
          },
          {
            asset_id: "table-1",
            document_id: "doc-1",
            asset_type: "table",
            source: {
              kind: "asset",
              document_id: "doc-1",
              asset_id: "table-1",
              workspace_node_id: "asset:doc-1:table-1",
            },
            caption: "SLA values",
            page_number: 4,
            url: "/assets/table-1",
            related_evidence_ids: ["ev-1"],
          },
        ],
      }),
      domainId: "domain-a",
      frameId: "frame-1",
      assistantMessageId: "assistant-1",
      createdAt: 10,
    });

    const kinds = seed.entries.map((entry) => entry.kind).sort();
    expect(kinds).toEqual(["figure", "table", "text"]);
  });

  it("sanitizes evidence snippets and generated source path titles", () => {
    const seed = toRetrievalFrameSeed({
      response: buildResponse({
        evidence: [
          {
            ...buildResponse().evidence[0],
            document_title: null,
            source_path: "7b7c8fd5-a6c3-4674-8c69-8f4267b2daf1#chunk-abc",
            text: "Section text\n\n![Image](data:image/png;base64,abcd1234)\n\nLine after image.",
          },
        ],
      }),
      domainId: "domain-a",
      frameId: "frame-1",
      assistantMessageId: "assistant-1",
      createdAt: 10,
    });

    expect(seed.entries[0].title).toBe("Retrieved evidence");
    expect(seed.entries[0].snippet).toBe("Section text Line after image.");
  });

  it("keeps pinned entries when unpinned entries are trimmed", () => {
    const first = toRetrievalFrameSeed({
      response: buildResponse(),
      domainId: "domain-a",
      frameId: "frame-1",
      assistantMessageId: "assistant-1",
      createdAt: 10,
    });
    const second = toRetrievalFrameSeed({
      response: buildResponse({
        evidence: [
          {
            evidence_id: "ev-2",
            source: {
              kind: "chunk",
              document_id: "doc-2",
              chunk_id: "chunk-2",
              workspace_node_id: "chunk:doc-2:chunk-2",
            },
            document_id: "doc-2",
            source_engine: "chunks",
            text: "Second",
            score: 0.4,
            document_title: "Doc Two",
            metadata: {},
          },
        ],
      }),
      domainId: "domain-a",
      frameId: "frame-2",
      assistantMessageId: "assistant-2",
      createdAt: 20,
    });
    const third = toRetrievalFrameSeed({
      response: buildResponse({
        evidence: [
          {
            evidence_id: "ev-3",
            source: {
              kind: "chunk",
              document_id: "doc-3",
              chunk_id: "chunk-3",
              workspace_node_id: "chunk:doc-3:chunk-3",
            },
            document_id: "doc-3",
            source_engine: "chunks",
            text: "Third",
            score: 0.3,
            document_title: "Doc Three",
            metadata: {},
          },
        ],
      }),
      domainId: "domain-a",
      frameId: "frame-3",
      assistantMessageId: "assistant-3",
      createdAt: 30,
    });

    let ledger = mergeRetrievalFrameIntoLedger({
      ledger: createEmptySessionContextLedger("domain-a"),
      frame: first.frame,
      entries: first.entries,
      limits: { maxFrames: 10, maxEntries: 2 },
    });
    const firstKey = Object.keys(ledger.entries)[0];
    ledger = pinSessionContextEntry(ledger, firstKey, true);
    ledger = mergeRetrievalFrameIntoLedger({
      ledger,
      frame: second.frame,
      entries: second.entries,
      limits: { maxFrames: 10, maxEntries: 2 },
    });
    ledger = mergeRetrievalFrameIntoLedger({
      ledger,
      frame: third.frame,
      entries: third.entries,
      limits: { maxFrames: 10, maxEntries: 2 },
    });

    expect(ledger.entries[firstKey]).toBeDefined();
    expect(ledger.entries[firstKey]?.pinned).toBe(true);
    expect(Object.keys(ledger.entries)).toHaveLength(2);
    expect(ledger.trimmedUnpinnedCount).toBe(1);
  });

  it("resets domain ledger state and request lifecycle clear state", () => {
    const frame = toRetrievalFrameSeed({
      response: buildResponse(),
      domainId: "domain-a",
      frameId: "frame-1",
      assistantMessageId: "assistant-1",
      createdAt: 10,
    });
    const mergedLedger = mergeRetrievalFrameIntoLedger({
      ledger: createEmptySessionContextLedger("domain-a"),
      frame: frame.frame,
      entries: frame.entries,
    });
    const selectedLedger = setSelectedLedgerEntry(
      setSessionContextFilter(mergedLedger, "this-answer"),
      Object.keys(mergedLedger.entries)[0],
    );
    const clearedLedger = clearLedgerForDomain("domain-b");
    const lifecycle = beginRequestLifecycle({
      requestId: "req-1",
      domainId: "domain-a",
      ownerAssistantMessageId: "assistant-1",
      abortController: new AbortController(),
    });

    expect(selectedLedger.frames.length).toBe(1);
    expect(clearedLedger).toEqual({
      domainId: "domain-b",
      frames: [],
      entries: {},
      filter: "all",
      trimmedUnpinnedCount: 0,
    });
    expect(isStaleRequestResult({ lifecycle, requestId: "req-2", domainId: "domain-a" })).toBe(true);
    expect(isStaleRequestResult({ lifecycle, requestId: "req-1", domainId: "domain-b" })).toBe(true);
    expect(isStaleRequestResult({ lifecycle, requestId: "req-1", domainId: "domain-a" })).toBe(false);
    expect(createEmptyRequestLifecycle()).toEqual({});
  });
});

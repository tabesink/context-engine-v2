import { beforeEach, describe, expect, it, vi } from "vitest";

import { retrieveApi, SUPPORTED_RETRIEVAL_MODES, toRetrievalMode } from "@/lib/api/retrieve";

describe("retrieveApi", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem: vi.fn(() => "retrieve-token"),
        },
      },
    });
  });

  it("posts the backend evidence retrieval contract", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          query: "find specs",
          mode: "hybrid",
          evidence: [],
          assets: [],
          debug: null,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await retrieveApi.retrieve({
      query: "find specs",
      mode: "hybrid",
      document_ids: ["doc-1"],
      lightrag_domain_id: "manuals",
      top_k: 8,
      include_debug: false,
      include_assets: true,
      include_thumbnails: true,
      max_assets: 5,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/retrieve",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          query: "find specs",
          mode: "hybrid",
          document_ids: ["doc-1"],
          lightrag_domain_id: "manuals",
          top_k: 8,
          include_debug: false,
          include_assets: true,
          include_thumbnails: true,
          max_assets: 5,
        }),
      }),
    );
  });

  it("forwards request init options for retrieve cancellation", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          query: "find specs",
          mode: "hybrid",
          evidence: [],
          assets: [],
          debug: null,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const controller = new AbortController();

    await retrieveApi.retrieve(
      {
        query: "find specs",
      },
      { signal: controller.signal },
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/retrieve",
      expect.objectContaining({
        signal: controller.signal,
      }),
    );
  });
});

describe("toRetrievalMode", () => {
  it("passes through only supported retrieval modes", () => {
    expect(SUPPORTED_RETRIEVAL_MODES.map(toRetrievalMode)).toEqual([
      "auto",
      "semantic",
      "navigation",
      "hybrid",
    ]);
  });
});

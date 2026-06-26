import { beforeEach, describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/client";
import { queryGraphs } from "@/lib/api/lightrag/graph";
import { SELECTED_DOMAIN_STORAGE_KEY } from "@/stores/lightrag-domain-store";

describe("LightRAG graph API", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    const storage = new Map<string, string>();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem: vi.fn((key: string) => storage.get(key) ?? null),
          setItem: vi.fn((key: string, value: string) => storage.set(key, value)),
          removeItem: vi.fn((key: string) => storage.delete(key)),
        },
      },
    });
  });

  it("does not call the fallback default domain when no domain is selected", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");

    await expect(queryGraphs("Safety", 2, 25)).rejects.toThrow("Select a LightRAG domain");

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces backend failures through the shared API error contract", async () => {
    window.localStorage.setItem(SELECTED_DOMAIN_STORAGE_KEY, "fatigue");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: "Graph service unavailable" }), {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "content-type": "application/json" },
      }),
    );

    const request = queryGraphs("Safety", 2, 25);

    await expect(request).rejects.toBeInstanceOf(APIError);
    await expect(request).rejects.toMatchObject({
      status: 503,
      body: { detail: "Graph service unavailable" },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/lightrag/domains/fatigue/graphs?label=Safety&max_depth=2&max_nodes=25",
      expect.objectContaining({
        credentials: "include",
      }),
    );
  });
});

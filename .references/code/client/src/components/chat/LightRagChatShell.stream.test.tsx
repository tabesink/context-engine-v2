/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LightRagChatShell } from "@/components/chat/LightRagChatShell";
import {
  clearSessionContextForNewChat,
  getChatSessionState,
  setChatSessionState,
} from "@/stores/chat-session-store";
import { getLightRagDomainState } from "@/stores/lightrag-domain-store";
import type { LightRagDomain } from "@/types/chat";

const fetchLightRagDomainsMock = vi.hoisted(() => vi.fn());
const { toastErrorMock } = vi.hoisted(() => ({
  toastErrorMock: vi.fn(),
}));

vi.mock("@/lib/api/domains", () => ({
  fetchLightRagDomains: fetchLightRagDomainsMock,
}));

vi.mock("sonner", () => ({
  toast: {
    error: toastErrorMock,
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { alt = "", src = "" } = props;
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt={String(alt)} src={String(src)} />;
  },
}));

describe("LightRagChatShell synthesis stream", () => {
  beforeAll(() => {
    class ResizeObserverPolyfill {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    Object.defineProperty(window, "ResizeObserver", {
      configurable: true,
      writable: true,
      value: ResizeObserverPolyfill,
    });
  });

  beforeEach(() => {
    clearSessionContextForNewChat();
    window.localStorage.clear();
    fetchLightRagDomainsMock.mockResolvedValue([domainFixture()]);
    getLightRagDomainState().setSelectedDomainId("domain-a");
    toastErrorMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("submits synthesis turns, receives sources and buffered answer, and records ledger entries", async () => {
    setChatSessionState({
      messages: [
        { id: "user-prev", role: "user", content: "Earlier question", createdAt: 1 },
        { id: "assistant-prev", role: "assistant", content: "Earlier answer", createdAt: 2 },
      ],
    });
    const sourcesPayload = {
      turn_id: "turn-1",
      scope: { domain: "domain-a", document_ids: null },
      evidence: [
        {
          evidence_id: "evidence-1",
          source: {
            kind: "chunk",
            document_id: "doc-1",
            chunk_id: "chunk-1",
            workspace_node_id: "chunk:doc-1:chunk-1",
          },
          document_id: "doc-1",
          source_engine: "lightrag",
          text: "Operating pressure limits and startup guidance.",
          score: 0.91,
          document_title: "Pump overview",
          metadata: {},
        },
      ],
      assets: [
        {
          asset_id: "figure-2",
          document_id: "doc-1",
          asset_type: "figure",
          source: {
            kind: "asset",
            document_id: "doc-1",
            asset_id: "figure-2",
            workspace_node_id: "asset:doc-1:figure-2",
          },
          caption: "Figure 2. Pump cross-section",
          page_number: 4,
          url: "/documents/doc-1/assets/figure-2",
          thumbnail_url: "/documents/doc-1/assets/figure-2/thumbnail",
          related_evidence_ids: ["evidence-1"],
        },
      ],
      citations: [],
    };
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith("/chat/capability")) {
        return Promise.resolve(
          new Response(JSON.stringify({ synthesis_available: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/chat/turn/stream")) {
        return Promise.resolve(
          new Response(
            [
              `event: sources\ndata: ${JSON.stringify(sourcesPayload)}\n\n`,
              'event: answer_complete\ndata: {"turn_id":"turn-1","status":"answered","answer":"Buffered answer","synthesis":{"state":"completed","generation_attempts":1}}\n\n',
            ].join(""),
            {
              status: 200,
              headers: { "content-type": "text/event-stream" },
            },
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
    });

    render(<LightRagChatShell />);

    const input = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(input, { target: { value: "What do pumps need?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByText("What do pumps need?")).toBeTruthy();
    expect(await screen.findByText("Buffered answer")).toBeTruthy();
    expect((await screen.findAllByText("Pump overview")).length).toBeGreaterThan(0);

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    const streamCall = fetchSpy.mock.calls.find((call) => String(call[0]).endsWith("/chat/turn/stream"));
    expect(streamCall).toBeTruthy();
    const request = JSON.parse(String(streamCall?.[1]?.body));
    expect(request).toMatchObject({
      question: "What do pumps need?",
      domain_id: "domain-a",
      client_turn_id: expect.any(String),
      conversation: {
        history: [
          { role: "user", content: "Earlier question" },
          { role: "assistant", content: "Earlier answer" },
        ],
      },
    });
    expect(request.model_profile_id).toBeUndefined();
    expect(request.prompt_profile_id).toBeUndefined();
    expect(request.provider).toBeUndefined();
    expect(request.model).toBeUndefined();
    expect(request.temperature).toBeUndefined();
    expect(request.user_prompt).toBeUndefined();
    expect(getChatSessionState().sessionContextLedger.frames).toHaveLength(1);
    expect(Object.keys(getChatSessionState().sessionContextLedger.entries).length).toBeGreaterThan(0);
    expect(Object.values(getChatSessionState().sessionContextLedger.entries)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "figure",
          title: "Figure - Page 4: Figure 2. Pump cross-section",
          relatedEvidenceIds: ["evidence-1"],
          relatedAssetIds: ["figure-2"],
        }),
      ]),
    );
  });

  it("keeps composer enabled, preserves input, and toasts when synthesis capability is false", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ synthesis_available: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    render(<LightRagChatShell />);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    expect(await screen.findByText("Synthesis: Setup required")).toBeTruthy();

    const input = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(input, { target: { value: "What do pumps need?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(toastErrorMock).toHaveBeenCalledWith(
        "Chat is not configured yet.\nAn administrator must select an LLM model in Settings before questions can be answered.",
      );
    });
    expect((input as HTMLTextAreaElement).value).toBe("What do pumps need?");
    expect(getChatSessionState().messages).toHaveLength(0);
  });

  it("sends conversational turns without a selected domain", async () => {
    getLightRagDomainState().setSelectedDomainId(null);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith("/chat/capability")) {
        return Promise.resolve(
          new Response(JSON.stringify({ synthesis_available: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/chat/turn/stream")) {
        return Promise.resolve(
          new Response(
            'event: answer_complete\ndata: {"turn_id":"turn-1","status":"answered","answer":"Hello. Ask a knowledge-base question when you are ready.","synthesis":{"state":"completed","generation_attempts":1}}\n\n',
            {
              status: 200,
              headers: { "content-type": "text/event-stream" },
            },
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
    });

    render(<LightRagChatShell />);

    const input = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(input, { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByText("Hi")).toBeTruthy();
    expect(await screen.findByText("Hello. Ask a knowledge-base question when you are ready.")).toBeTruthy();
    const streamCall = fetchSpy.mock.calls.find((call) => String(call[0]).endsWith("/chat/turn/stream"));
    const request = JSON.parse(String(streamCall?.[1]?.body));
    expect(request).toMatchObject({
      question: "Hi",
      client_turn_id: expect.any(String),
    });
    expect(request.domain_id).toBeUndefined();
    expect(getChatSessionState().sessionContextLedger.frames).toHaveLength(0);
  });

  it("keeps domain-required behavior for knowledge-base turns without a selected domain", async () => {
    fetchLightRagDomainsMock.mockResolvedValue([]);
    getLightRagDomainState().setSelectedDomainId(null);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith("/chat/capability")) {
        return Promise.resolve(
          new Response(JSON.stringify({ synthesis_available: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/chat/turn/stream")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              detail: {
                code: "CHAT_DOMAIN_REQUIRED",
                message: "Select a LightRAG Domain before asking knowledge-base questions.",
              },
            }),
            {
              status: 400,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
    });

    render(<LightRagChatShell />);

    const input = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(input, { target: { value: "What do pumps need?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByText("The retrieval request failed before a response was returned.")).toBeTruthy();
    expect(
      (await screen.findAllByText("Select a LightRAG Domain before asking knowledge-base questions.")).length,
    ).toBeGreaterThan(0);
    expect(fetchSpy.mock.calls.filter((call) => String(call[0]).endsWith("/chat/turn/stream"))).toHaveLength(1);
  });

  it("handles 409 synthesis-unavailable by preserving input, refreshing capability, and skipping turn render", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      const url = String(_input);
      if (url.endsWith("/chat/capability")) {
        const capability = fetchSpy.mock.calls.filter((call) => String(call[0]).endsWith("/chat/capability")).length;
        return Promise.resolve(
          new Response(JSON.stringify({ synthesis_available: capability > 1 ? false : true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/chat/turn/stream")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              detail: {
                code: "SYNTHESIS_CONFIGURATION_UNAVAILABLE",
                message: "Chat is not configured yet.",
              },
            }),
            {
              status: 409,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      if (init?.signal?.aborted) {
        return Promise.reject(new DOMException("The operation was aborted.", "AbortError"));
      }
      return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
    });

    render(<LightRagChatShell />);

    const input = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(input, { target: { value: "What do pumps need?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith(
        "Chat is not configured yet.\nAn administrator must select an LLM model in Settings before questions can be answered.",
      );
      expect(fetchSpy.mock.calls.filter((call) => String(call[0]).endsWith("/chat/capability")).length).toBe(2);
    });

    expect((input as HTMLTextAreaElement).value).toBe("What do pumps need?");
    expect(getChatSessionState().messages).toHaveLength(0);
  });

  it("aborts the active synthesis stream when the selected domain changes", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith("/chat/capability")) {
        return Promise.resolve(
          new Response(JSON.stringify({ synthesis_available: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/chat/turn/stream")) {
        const signal = init?.signal;
        return new Promise<Response>((_resolve, reject) => {
          if (signal?.aborted) {
            reject(new DOMException("The operation was aborted.", "AbortError"));
            return;
          }
          signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        });
      }
      return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
    });

    render(<LightRagChatShell />);

    const input = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(input, { target: { value: "What do pumps need?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => {
      expect(fetchSpy.mock.calls.filter((call) => String(call[0]).endsWith("/chat/turn/stream")).length).toBe(1);
    });
    getLightRagDomainState().setSelectedDomainId("domain-b");

    await waitFor(() => {
      expect(getChatSessionState().status).toBe("idle");
      expect(getChatSessionState().requestLifecycle.currentRequestId).toBeUndefined();
    });
  });

  it("renders evidence-only fallback text and preserves sources", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith("/chat/capability")) {
        return Promise.resolve(
          new Response(JSON.stringify({ synthesis_available: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/chat/turn/stream")) {
        return Promise.resolve(
          new Response(
            [
              'event: sources\ndata: {"turn_id":"turn-1","scope":{"domain":"domain-a","document_ids":null},"evidence":[{"evidence_id":"evidence-1","source":{"kind":"chunk","document_id":"doc-1","chunk_id":"chunk-1","workspace_node_id":"chunk:doc-1:chunk-1"},"document_id":"doc-1","source_engine":"lightrag","text":"Operating pressure limits and startup guidance.","score":0.91,"document_title":"Pump overview","metadata":{}}]}\n\n',
              'event: evidence_only\ndata: {"turn_id":"turn-1","status":"evidence_only","synthesis":{"state":"generation_unavailable","generation_attempts":1,"error_code":"provider_timeout"}}\n\n',
            ].join(""),
            {
              status: 200,
              headers: { "content-type": "text/event-stream" },
            },
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
    });

    render(<LightRagChatShell />);

    const input = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(input, { target: { value: "What do pumps need?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByText("What do pumps need?")).toBeTruthy();
    expect(
      await screen.findByText("Retrieved context is available, but answer synthesis is temporarily unavailable."),
    ).toBeTruthy();
    expect((await screen.findAllByText("Pump overview")).length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(getChatSessionState().status).toBe("idle");
      expect(getChatSessionState().requestLifecycle.currentRequestId).toBeUndefined();
    });
  });
});

function domainFixture(): LightRagDomain {
  return {
    domain_id: "domain-a",
    workspace: "workspace-a",
    port: 8021,
    service: "lightrag-domain-a",
    base_url: "http://lightrag-domain-a:8021",
    available: true,
  };
}

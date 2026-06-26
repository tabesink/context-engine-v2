import { afterEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/client";
import {
  fetchChatSynthesisCapability,
  streamChatTurn,
  type ChatTurnStreamEvent,
} from "@/lib/api/chat-query";

describe("chat-query api", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches synthesis capability for the chat surface", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ synthesis_available: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(fetchChatSynthesisCapability()).resolves.toEqual({ synthesis_available: false });
  });

  it("sends provided conversation history without client-side rebudgeting", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        'event: answer_complete\ndata: {"turn_id":"turn-1","status":"answered","answer":"OK","synthesis":{"state":"completed","generation_attempts":1}}\n\n',
        {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        },
      ),
    );

    await streamChatTurn(
      {
        question: "What changed?",
        domain_id: "fatigue",
        client_turn_id: "turn-client-history",
        conversation: {
          history: [
            { role: "user", content: "  keep whitespace-trimmed upstream  " },
            { role: "assistant", content: "response" },
          ],
        },
      },
      { onEvent: () => {} },
    );

    const [, requestInit] = fetchSpy.mock.calls[0] ?? [];
    const payload = JSON.parse(String(requestInit?.body ?? "{}"));
    expect(payload.conversation.history).toEqual([
      { role: "user", content: "  keep whitespace-trimmed upstream  " },
      { role: "assistant", content: "response" },
    ]);
  });

  it("parses chat-turn sse events including answer-complete and evidence-only turns", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        [
          'event: sources\ndata: {"turn_id":"turn-1","scope":{"domain":"fatigue","document_ids":null},"evidence":[],"citations":[]}\n\n',
          'event: answer_complete\ndata: {"turn_id":"turn-1","status":"answered","answer":"Hello","synthesis":{"state":"completed","generation_attempts":1}}\n\n',
          'event: evidence_only\ndata: {"turn_id":"turn-1","status":"evidence_only","synthesis":{"state":"generation_unavailable","generation_attempts":1}}\n\n',
        ].join(""),
        {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        },
      ),
    );
    const events: ChatTurnStreamEvent[] = [];
    await streamChatTurn(
      {
        question: "What changed?",
        domain_id: "fatigue",
        client_turn_id: "turn-client-1",
      },
      {
        onEvent: (event) => events.push(event),
      },
    );
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(events.map((event) => event.event)).toEqual(["sources", "answer_complete", "evidence_only"]);
    expect(events[1]).toEqual({
      event: "answer_complete",
      turn_id: "turn-1",
      status: "answered",
      answer: "Hello",
      synthesis: { state: "completed", generation_attempts: 1 },
    });
  });

  it("throws APIError for non-2xx responses with typed detail payload", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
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
    await expect(
      streamChatTurn(
        {
          question: "What changed?",
          domain_id: "fatigue",
          client_turn_id: "turn-client-2",
        },
        { onEvent: () => {} },
      ),
    ).rejects.toMatchObject({
      name: "APIError",
      status: 409,
      message: "Chat is not configured yet.",
    });
  });

  it("throws APIError for plain non-2xx responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: "Bad request" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(
      streamChatTurn(
        {
          question: "What changed?",
          domain_id: "fatigue",
          client_turn_id: "turn-client-3",
        },
        { onEvent: () => {} },
      ),
    ).rejects.toBeInstanceOf(APIError);
  });

  it("fails fast when SSE buffer grows beyond parser limit", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("x".repeat(300_000), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
    );

    await expect(
      streamChatTurn(
        {
          question: "What changed?",
          domain_id: "fatigue",
          client_turn_id: "turn-client-4",
        },
        { onEvent: () => {} },
      ),
    ).rejects.toThrow("Chat stream payload exceeded parser buffer limit.");
  });
});

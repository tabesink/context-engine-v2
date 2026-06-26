import { getAccessToken, resolveApiBase, toApiError } from "@/lib/api/client";
import type { RetrieveAsset, RetrieveEvidence } from "@/lib/api/retrieve";

export type ChatTurnRequest = {
  domain_id?: string;
  client_turn_id: string;
  question: string;
  conversation?: {
    history: Array<{ role: "user" | "assistant"; content: string }>;
  };
};

export type ChatSynthesisCapability = {
  schema_version?: string;
  state?: "ready" | "setup_required" | "configuration_invalid";
  synthesis_available: boolean;
};

export type ChatTurnSourcesEvent = {
  event: "sources";
  turn_id: string;
  scope: {
    domain: string;
    document_ids?: string[] | null;
  };
  evidence: RetrieveEvidence[];
  assets?: RetrieveAsset[];
  citations?: Array<{
    reference_id?: string | null;
    source_path?: string | null;
    document_id?: string | null;
  }>;
  context_budget?: {
    context_truncated: boolean;
    history_retained: number;
    history_dropped: number;
    evidence_retained: number;
    evidence_dropped: number;
  };
};

export type ChatTurnSynthesis = {
  state: string;
  generation_attempts: number;
  error_code?: string | null;
};

export type ChatTurnAnswerCompleteEvent = {
  event: "answer_complete";
  turn_id: string;
  status: "answered";
  answer: string;
  synthesis: ChatTurnSynthesis;
};

export type ChatTurnEvidenceOnlyEvent = {
  event: "evidence_only";
  turn_id: string;
  status: "evidence_only";
  synthesis: ChatTurnSynthesis;
};

export type ChatTurnErrorEvent = {
  event: "error";
  turn_id: string;
  code: string;
  message: string;
};

export type ChatTurnStreamEvent =
  | ChatTurnSourcesEvent
  | ChatTurnAnswerCompleteEvent
  | ChatTurnEvidenceOnlyEvent
  | ChatTurnErrorEvent;

export async function fetchChatSynthesisCapability(
  options: {
    signal?: AbortSignal;
  } = {},
): Promise<ChatSynthesisCapability> {
  const url = `${resolveApiBase()}/chat/capability`;
  const headers = new Headers({ Accept: "application/json" });
  const token = getAccessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include",
    headers,
    signal: options.signal,
  });
  if (!response.ok) {
    throw await toApiError(response);
  }
  return (await response.json()) as ChatSynthesisCapability;
}

export async function streamChatTurn(
  request: ChatTurnRequest,
  options: {
    signal?: AbortSignal;
    onEvent: (event: ChatTurnStreamEvent) => void;
  },
): Promise<void> {
  const url = `${resolveApiBase()}/chat/turn/stream`;
  const headers = new Headers({
    Accept: "text/event-stream",
    "Content-Type": "application/json",
  });
  const token = getAccessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(request),
    signal: options.signal,
  });
  if (!response.ok) {
    throw await toApiError(response);
  }
  if (!response.body) {
    throw new Error("Chat stream response did not include a readable body.");
  }
  await readSseStream(response.body, options.onEvent);
}

const MAX_SSE_BUFFER_CHARS = 256_000;

async function readSseStream(
  stream: ReadableStream<Uint8Array>,
  onEvent: (event: ChatTurnStreamEvent) => void,
): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    if (buffer.length > MAX_SSE_BUFFER_CHARS) {
      throw new Error("Chat stream payload exceeded parser buffer limit.");
    }
    const parsed = consumeSseBuffer(buffer);
    buffer = parsed.remaining;
    for (const event of parsed.events) {
      onEvent(event);
    }
  }
  buffer += decoder.decode();
  const parsed = consumeSseBuffer(buffer);
  for (const event of parsed.events) {
    onEvent(event);
  }
}

function consumeSseBuffer(buffer: string): { events: ChatTurnStreamEvent[]; remaining: string } {
  const events: ChatTurnStreamEvent[] = [];
  let rest = buffer;
  while (true) {
    const boundaryIdx = rest.indexOf("\n\n");
    if (boundaryIdx < 0) break;
    const rawEvent = rest.slice(0, boundaryIdx);
    rest = rest.slice(boundaryIdx + 2);
    const parsed = parseSseEvent(rawEvent);
    if (parsed) events.push(parsed);
  }
  return { events, remaining: rest };
}

function parseSseEvent(rawEvent: string): ChatTurnStreamEvent | null {
  const lines = rawEvent.split("\n");
  const eventLine = lines.find((line) => line.startsWith("event:"));
  const dataLines = lines.filter((line) => line.startsWith("data:"));
  if (!eventLine || dataLines.length === 0) return null;
  const eventName = eventLine.replace(/^event:\s*/, "").trim();
  const payloadRaw = dataLines.map((line) => line.replace(/^data:\s*/, "")).join("\n");
  try {
    const payload = JSON.parse(payloadRaw) as Record<string, unknown>;
    if (eventName === "sources") {
      return { event: "sources", ...(payload as Omit<ChatTurnSourcesEvent, "event">) };
    }
    if (eventName === "answer_complete") {
      return { event: "answer_complete", ...(payload as Omit<ChatTurnAnswerCompleteEvent, "event">) };
    }
    if (eventName === "evidence_only") {
      return { event: "evidence_only", ...(payload as Omit<ChatTurnEvidenceOnlyEvent, "event">) };
    }
    if (eventName === "error") {
      return { event: "error", ...(payload as Omit<ChatTurnErrorEvent, "event">) };
    }
  } catch {
    return null;
  }
  return null;
}


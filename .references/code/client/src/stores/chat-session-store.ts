"use client";

import { useSyncExternalStore } from "react";
import {
  clearLedgerForDomain,
  clearLedgerForNewChat,
  clearRequestLifecycle,
  createEmptyRequestLifecycle,
  createEmptySessionContextLedger,
  type SessionContextLedger,
  type SessionContextRequestLifecycle,
} from "@/lib/session-context-ledger";
import type {
  ActivityEntry,
  AssistantTurnContext,
  ChatMessage,
  PipelineProgressEvent,
  SourceNavigatorState,
} from "@/types/chat";

type ConnectionStatus = "idle" | "connecting" | "streaming" | "error";

type ChatSessionState = {
  messages: ChatMessage[];
  activities: ActivityEntry[];
  conversationId: string;
  sessionContextLedger: SessionContextLedger;
  requestLifecycle: SessionContextRequestLifecycle;
  contextByAssistantId: Record<string, AssistantTurnContext>;
  progressByAssistantId: Record<string, PipelineProgressEvent[]>;
  selectedAssistantMessageId?: string;
  sourceNavigator: SourceNavigatorState;
  status: ConnectionStatus;
  lastError?: string;
};

type ChatSessionPatch = Partial<ChatSessionState> | ((state: ChatSessionState) => Partial<ChatSessionState>);

const listeners = new Set<() => void>();

let state: ChatSessionState = {
  messages: [],
  activities: [],
  conversationId: createId("conv"),
  sessionContextLedger: createEmptySessionContextLedger(null),
  requestLifecycle: createEmptyRequestLifecycle(),
  contextByAssistantId: {},
  progressByAssistantId: {},
  sourceNavigator: { loading: false },
  status: "idle",
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return state;
}

export function getChatSessionState() {
  return getSnapshot();
}

export function setChatSessionState(patch: ChatSessionPatch) {
  const nextPatch = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...nextPatch };
  listeners.forEach((listener) => listener());
}

export function clearSessionContextForDomain(domainId: string | null) {
  setChatSessionState((session) => ({
    sessionContextLedger: clearLedgerForDomain(domainId),
    requestLifecycle: clearRequestLifecycle(),
    selectedAssistantMessageId: undefined,
    sourceNavigator: { loading: false },
    contextByAssistantId: {},
    progressByAssistantId: {},
    lastError: undefined,
    status: "idle",
    conversationId: session.conversationId,
    messages: session.messages,
    activities: session.activities,
  }));
}

export function clearSessionContextForNewChat() {
  setChatSessionState((session) => ({
    conversationId: createId("conv"),
    messages: [],
    activities: [],
    contextByAssistantId: {},
    progressByAssistantId: {},
    selectedAssistantMessageId: undefined,
    sourceNavigator: { loading: false },
    status: "idle",
    lastError: undefined,
    sessionContextLedger: clearLedgerForNewChat(session.sessionContextLedger.domainId),
    requestLifecycle: clearRequestLifecycle(),
  }));
}

export function useChatSessionStore<T = ChatSessionState>(
  selector: (state: ChatSessionState) => T = (value) => value as T,
): T {
  return useSyncExternalStore(subscribe, () => selector(getSnapshot()), () => selector(getSnapshot()));
}

export function createId(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

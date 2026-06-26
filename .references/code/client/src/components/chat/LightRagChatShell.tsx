"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftFromLine } from "lucide-react";
import { toast } from "sonner";
import {
  fetchWorkspaceSourceContext,
  nodeIdFromSourceLocator,
} from "@/lib/api/lightrag/workspace-context";
import { ChatComposer } from "@/components/chat/ChatComposer";
import { ConversationView } from "@/components/chat/ConversationView";
import { SidePanel } from "@/components/chat/SidePanel";
import { RoutePageHeaderSection } from "@/components/layout/route-page-chrome";
import { Button } from "@/components/ui/button";
import {
  fetchChatSynthesisCapability,
  streamChatTurn,
} from "@/lib/api/chat-query";
import { APIError } from "@/lib/api/client";
import type { RetrieveResponse } from "@/lib/api/retrieve";
import { adaptRetrieveResponse } from "@/lib/retrieve-response-adapter";
import {
  beginRequestLifecycle,
  clearRequestLifecycle,
  isStaleRequestResult,
  mergeRetrievalFrameIntoLedger,
  pinSessionContextEntry,
  setSelectedLedgerEntry,
  setSessionContextFilter,
  toRetrievalFrameSeed,
  type SessionContextEntry,
} from "@/lib/session-context-ledger";
import { errorMessage } from "@/lib/utils";
import {
  clearSessionContextForDomain,
  createId,
  getChatSessionState,
  setChatSessionState,
  useChatSessionStore,
} from "@/stores/chat-session-store";
import {
  getSelectedLightRagDomainId,
  useLightRagDomainStore,
} from "@/stores/lightrag-domain-store";
import type {
  AssistantTurnContext,
  ActivityEntry,
  ChatMessage,
  PipelineProgressEvent,
} from "@/types/chat";

const SETUP_UNAVAILABLE_TOAST = [
  "Chat is not configured yet.",
  "An administrator must select an LLM model in Settings before questions can be answered.",
].join("\n");
const EVIDENCE_ONLY_MESSAGE =
  "Retrieved context is available, but answer synthesis is temporarily unavailable.";

type ConnectionStatus = "idle" | "connecting" | "streaming" | "error";

export function LightRagChatShell() {
  const messages = useChatSessionStore((session) => session.messages);
  const contextByAssistantId = useChatSessionStore((session) => session.contextByAssistantId);
  const progressByAssistantId = useChatSessionStore((session) => session.progressByAssistantId);
  const selectedAssistantMessageId = useChatSessionStore((session) => session.selectedAssistantMessageId);
  const sessionContextLedger = useChatSessionStore((session) => session.sessionContextLedger);
  const sourceNavigator = useChatSessionStore((session) => session.sourceNavigator);
  const requestLifecycle = useChatSessionStore((session) => session.requestLifecycle);
  const status = useChatSessionStore((session) => session.status);
  const lastError = useChatSessionStore((session) => session.lastError);
  const [sidePanelOpen, setSidePanelOpen] = useState(true);
  const lightragDomains = useLightRagDomainStore((domainState) => domainState.domains);
  const selectedDomainId = useLightRagDomainStore((domainState) => domainState.selectedDomainId);
  const domainStatus = useLightRagDomainStore((domainState) => domainState.status);
  const domainError = useLightRagDomainStore((domainState) => domainState.error);
  const loadDomains = useLightRagDomainStore((domainState) => domainState.loadDomains);
  const setSelectedDomainId = useLightRagDomainStore((domainState) => domainState.setSelectedDomainId);
  const setMessages = useCallback((update: StateUpdate<ChatMessage[]>) => {
    setChatSessionState((session) => ({ messages: resolveNext(session.messages, update) }));
  }, []);
  const setActivities = useCallback((update: StateUpdate<ActivityEntry[]>) => {
    setChatSessionState((session) => ({ activities: resolveNext(session.activities, update) }));
  }, []);
  const setProgressByAssistantId = useCallback((update: StateUpdate<Record<string, PipelineProgressEvent[]>>) => {
    setChatSessionState((session) => ({ progressByAssistantId: resolveNext(session.progressByAssistantId, update) }));
  }, []);
  const setContextByAssistantId = useCallback((update: StateUpdate<Record<string, AssistantTurnContext>>) => {
    setChatSessionState((session) => ({ contextByAssistantId: resolveNext(session.contextByAssistantId, update) }));
  }, []);
  const setSelectedAssistantMessageId = useCallback((update: StateUpdate<string | undefined>) => {
    setChatSessionState((session) => ({ selectedAssistantMessageId: resolveNext(session.selectedAssistantMessageId, update) }));
  }, []);
  const setStatus = useCallback((status: ConnectionStatus) => {
    setChatSessionState({ status });
  }, []);
  const setLastError = useCallback((lastError: string | undefined) => {
    setChatSessionState({ lastError });
  }, []);
  const previousSelectedDomainIdRef = useRef<string | null>(null);
  const [synthesisAvailable, setSynthesisAvailable] = useState(true);

  const refreshCapability = useCallback(async () => {
    try {
      const capability = await fetchChatSynthesisCapability();
      setSynthesisAvailable(capability.synthesis_available);
    } catch {
      // Keep existing capability value when refresh fails.
    }
  }, []);

  useEffect(() => {
    void loadDomains();
  }, [loadDomains]);

  useEffect(() => {
    const task = window.setTimeout(() => {
      void refreshCapability();
    }, 0);
    return () => window.clearTimeout(task);
  }, [refreshCapability]);

  useEffect(() => {
    const nextDomainId = selectedDomainId ?? null;
    const previousDomainId = previousSelectedDomainIdRef.current;
    previousSelectedDomainIdRef.current = nextDomainId;
    if (!previousDomainId || previousDomainId === nextDomainId) return;

    getChatSessionState().requestLifecycle.abortController?.abort();
    clearSessionContextForDomain(nextDomainId);
  }, [selectedDomainId]);

  const displayedLastError = lastError ?? (domainStatus === "error" ? domainError : undefined);

  const submit = useCallback(
    async (content: string) => {
      if (!synthesisAvailable) {
        toast.error(SETUP_UNAVAILABLE_TOAST);
        void refreshCapability();
        return false;
      }
      const historyForTurn = getChatSessionState().messages.reduce<
        Array<{ role: "user" | "assistant"; content: string }>
      >((history, message) => {
        if ((message.role !== "user" && message.role !== "assistant") || !message.content.trim()) {
          return history;
        }
        history.push({ role: message.role, content: message.content.trim() });
        return history;
      }, []);

      const userMessage: ChatMessage = {
        id: createId("user"),
        role: "user",
        content,
        createdAt: Date.now(),
      };
      const assistantId = createId("assistant");
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        createdAt: Date.now() + 1,
      };
      const activityId = createId("activity");
      const domainId = getSelectedLightRagDomainId();
      const requestDomainId = domainId ?? "conversation";
      const activity: ActivityEntry = {
        id: activityId,
        label: "Query started",
        detail: domainId
          ? `Retrieving evidence from LightRAG Domain ${domainId}.`
          : "Starting chat turn (server will decide if a domain is required).",
        createdAt: Date.now(),
        status: "pending",
      };

      setMessages((current) => [...current, userMessage, assistantMessage]);
      setActivities((current) => [activity, ...current].slice(0, 8));
      setProgressByAssistantId((current) => ({ ...current, [assistantId]: [] }));
      setLastError(undefined);
      setStatus("connecting");
      setSelectedAssistantMessageId(assistantId);
      const activeAssistantId = assistantId;
      const clientTurnId = createId("turn");
      const requestId = createId("request");
      const abortController = new AbortController();
      let terminalEventReceived = false;

      requestLifecycle.abortController?.abort();
      setChatSessionState((session) => ({
        requestLifecycle: beginRequestLifecycle({
          requestId,
          domainId: requestDomainId,
          ownerAssistantMessageId: assistantId,
          abortController,
        }),
        sessionContextLedger: {
          ...session.sessionContextLedger,
          domainId: domainId ?? session.sessionContextLedger.domainId,
          activeAssistantMessageId: assistantId,
        },
      }));

      const clearActiveRequestLifecycle = () => {
        setChatSessionState((session) => {
          if (
            isStaleRequestResult({
              lifecycle: session.requestLifecycle,
              requestId,
              domainId: requestDomainId,
            })
          ) {
            return {};
          }
          return { requestLifecycle: clearRequestLifecycle() };
        });
      };

      const updateActivity = (next: Pick<ActivityEntry, "label" | "detail" | "status">) => {
        setActivities((current) =>
          current.map((entry) => (entry.id === activityId ? { ...entry, ...next } : entry)),
        );
      };

      const updateAssistantMessage = (
        content: string,
        options: { error?: string; preserveExistingContent?: boolean } = {},
      ) => {
        setMessages((current) =>
          current.map((item) =>
            item.id === activeAssistantId
              ? {
                  ...item,
                  content: options.preserveExistingContent ? item.content || content : content,
                  error: options.error,
                }
              : item,
          ),
        );
      };

      const markTurnCanceled = () => {
        if (
          isStaleRequestResult({
            lifecycle: getChatSessionState().requestLifecycle,
            requestId,
            domainId: requestDomainId,
          })
        ) {
          return;
        }
        setStatus("idle");
        updateActivity({
          label: "Query canceled",
          detail: "The active answer stream was canceled.",
          status: "complete",
        });
        clearActiveRequestLifecycle();
      };

      const markStreamEndedWithoutTerminalEvent = () => {
        if (
          isStaleRequestResult({
            lifecycle: getChatSessionState().requestLifecycle,
            requestId,
            domainId: requestDomainId,
          })
        ) {
          return;
        }
        const message = "Chat stream ended before completion.";
        setLastError(message);
        setStatus("error");
        updateAssistantMessage(message, { error: message, preserveExistingContent: true });
        updateActivity({ label: "Query failed", detail: message, status: "error" });
        clearActiveRequestLifecycle();
      };

      const rollbackOptimisticTurn = () => {
        setMessages((current) => current.filter((item) => item.id !== userMessage.id && item.id !== assistantId));
        setActivities((current) => current.filter((entry) => entry.id !== activityId));
        setProgressByAssistantId((current) => {
          const next = { ...current };
          delete next[assistantId];
          return next;
        });
        clearActiveRequestLifecycle();
      };

      try {
        await streamChatTurn(
          {
            question: content,
            ...(domainId ? { domain_id: domainId } : {}),
            client_turn_id: clientTurnId,
            conversation: historyForTurn.length ? { history: historyForTurn } : undefined,
          },
          {
            signal: abortController.signal,
            onEvent: (event) => {
              if (
                isStaleRequestResult({
                  lifecycle: getChatSessionState().requestLifecycle,
                  requestId,
                  domainId: requestDomainId,
                })
              ) {
                return;
              }
              if (event.event === "sources") {
                if (!domainId) return;
                const retrieveLikeResponse = toRetrieveLikeResponse(content, event.evidence, event.assets ?? []);
                const adapted = adaptRetrieveResponse(retrieveLikeResponse);
                const ledgerSeed = toRetrievalFrameSeed({
                  response: retrieveLikeResponse,
                  domainId,
                  frameId: createId("frame"),
                  assistantMessageId: activeAssistantId,
                  retrievalSummary: adapted.retrievalSummary,
                });
                setContextByAssistantId((current) => ({
                  ...current,
                  [activeAssistantId]: {
                    assistantMessageId: activeAssistantId,
                    contextItems: adapted.contextItems,
                    retrievalSummary: adapted.retrievalSummary,
                  },
                }));
                setChatSessionState((session) => ({
                  sessionContextLedger: mergeRetrievalFrameIntoLedger({
                    ledger: session.sessionContextLedger,
                    frame: ledgerSeed.frame,
                    entries: ledgerSeed.entries,
                  }),
                }));
                setStatus("streaming");
                return;
              }
              if (event.event === "error") {
                terminalEventReceived = true;
                setLastError(event.message);
                setStatus("error");
                updateAssistantMessage("The answer stream failed after sources were retrieved.", {
                  error: event.message,
                  preserveExistingContent: true,
                });
                updateActivity({ label: "Query failed", detail: event.message, status: "error" });
                clearActiveRequestLifecycle();
                return;
              }
              if (event.event === "answer_complete") {
                terminalEventReceived = true;
                updateAssistantMessage(event.answer);
                updateActivity({
                  label: "Query complete",
                  detail: "Synthesized answer complete.",
                  status: "complete",
                });
                setStatus("idle");
                clearActiveRequestLifecycle();
                return;
              }
              if (event.event === "evidence_only") {
                terminalEventReceived = true;
                updateAssistantMessage(EVIDENCE_ONLY_MESSAGE);
                updateActivity({
                  label: "Query complete",
                  detail: "Answer synthesis unavailable after retrieval; sources remain available.",
                  status: "complete",
                });
                setStatus("idle");
                clearActiveRequestLifecycle();
              }
            },
          },
        );
        if (!terminalEventReceived) {
          if (abortController.signal.aborted) {
            markTurnCanceled();
          } else {
            markStreamEndedWithoutTerminalEvent();
          }
        }
        return true;
      } catch (error) {
        if (
          isStaleRequestResult({
            lifecycle: getChatSessionState().requestLifecycle,
            requestId,
            domainId: requestDomainId,
          })
        ) {
          return true;
        }
        if (isSynthesisConfigurationUnavailable(error)) {
          rollbackOptimisticTurn();
          setStatus("idle");
          setLastError(undefined);
          toast.error(SETUP_UNAVAILABLE_TOAST);
          void refreshCapability();
          return false;
        }
        if (isAbortError(error)) {
          markTurnCanceled();
          return true;
        }
        const message = error instanceof Error ? error.message : "LightRAG Domain query failed.";
        setLastError(message);
        setStatus("error");
        updateAssistantMessage("The retrieval request failed before a response was returned.", {
          error: message,
          preserveExistingContent: true,
        });
        updateActivity({ label: "Query failed", detail: message, status: "error" });
        clearActiveRequestLifecycle();
        return true;
      } finally {
        setProgressByAssistantId((current) => ({
          ...current,
          [activeAssistantId]: [],
        }));
      }
    },
    [
      setActivities,
      setContextByAssistantId,
      setLastError,
      setMessages,
      setProgressByAssistantId,
      setSelectedAssistantMessageId,
      setStatus,
      requestLifecycle.abortController,
      refreshCapability,
      synthesisAvailable,
    ],
  );

  const loadSourceNavigator = useCallback(async (domainId: string | null, nodeId: string, selectedTreeLabel?: string) => {
    if (!domainId) {
      setSidePanelOpen(true);
      setChatSessionState({
        sourceNavigator: {
          selectedDomainId: undefined,
          selectedNodeId: nodeId,
          selectedTreeLabel,
          loading: false,
          error: "Select a LightRAG Domain before opening source context.",
        },
      });
      return;
    }
    setSidePanelOpen(true);
    setChatSessionState({
      sourceNavigator: {
        selectedDomainId: domainId,
        selectedNodeId: nodeId,
        selectedTreeLabel,
        loading: true,
      },
    });

    try {
      const context = await fetchWorkspaceSourceContext(domainId, nodeId);
      setChatSessionState((current) => {
        if (current.sourceNavigator.selectedNodeId !== nodeId) return {};
        return {
          sourceNavigator: {
            ...current.sourceNavigator,
            context,
            loading: false,
            error: undefined,
          },
        };
      });
    } catch (error) {
      const message = errorMessage(error, "Could not load source context.");
      setChatSessionState((current) => {
        if (current.sourceNavigator.selectedNodeId !== nodeId) return {};
        return {
          sourceNavigator: {
            ...current.sourceNavigator,
            loading: false,
            error: message,
          },
        };
      });
    }
  }, []);

  const handleContextEntrySelect = useCallback(
    (entry: SessionContextEntry) => {
      const sourceRequest = sourceContextRequestForEntry(entry);
      setChatSessionState((session) => ({
        sessionContextLedger: setSelectedLedgerEntry(session.sessionContextLedger, entry.key),
      }));
      void loadSourceNavigator(
        sourceRequest.domainId,
        sourceRequest.nodeId,
        sourceRequest.selectedTreeLabel,
      );
    },
    [loadSourceNavigator],
  );

  const handleAssistantSelect = useCallback(
    (messageId: string) => {
      setChatSessionState((session) => ({
        selectedAssistantMessageId: messageId,
        sessionContextLedger: {
          ...session.sessionContextLedger,
          activeAssistantMessageId: messageId,
        },
      }));
    },
    [],
  );

  const busy = status === "connecting" || status === "streaming";
  const selectedTurnContext = selectedAssistantMessageId
    ? contextByAssistantId[selectedAssistantMessageId]
    : undefined;
  const activeProgressItems = selectedAssistantMessageId
    ? progressByAssistantId[selectedAssistantMessageId] ?? []
    : [];
  return (
    <main className="flex h-full min-h-0 bg-white">
      <section className="min-h-0 flex min-w-0 flex-1 flex-col overflow-auto pb-6" aria-labelledby="chat-heading">
        <RoutePageHeaderSection
          headingId="chat-heading"
          title="Chat"
          controlsAriaLabel="Chat controls"
          trailing={
            sidePanelOpen ? null : (
              <Button
                type="button"
                onClick={() => setSidePanelOpen(true)}
                variant="ghost"
                size="icon"
                className="text-muted-foreground lg:hidden"
                aria-label="Expand context panel"
              >
                <ArrowLeftFromLine className="size-4" aria-hidden />
              </Button>
            )
          }
        />

        <ConversationView
          messages={messages}
          busy={busy}
          selectedAssistantMessageId={selectedAssistantMessageId}
          onAssistantSelect={handleAssistantSelect}
          emptyState={
            <div className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-lg bg-background px-6 py-8 text-center">
              <Image src="/logo.svg" alt="Knowledge Graph" width={112} height={112} priority className="h-28 w-28 text-foreground" />
              <p className="text-xl font-medium tracking-tight text-foreground">Query the Knowledge Base</p>
              <Button
                type="button"
                onClick={() => void submit("Summarize the indexed corpus and list the most important topics.")}
                disabled={busy}
                variant="secondary"
                size="sm"
                className="mt-1"
              >
                Describe the contents in this knowledge base
              </Button>
            </div>
          }
        />

        <div className="px-4 pt-3 pb-8 sm:px-6">
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
            <div
              className={`inline-flex w-fit items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${
                synthesisAvailable
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${synthesisAvailable ? "bg-emerald-500" : "bg-amber-500"}`}
                aria-hidden
              />
              Synthesis: {synthesisAvailable ? "Ready" : "Setup required"}
            </div>
            {displayedLastError ? (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-red-500" aria-hidden />
                <span>{displayedLastError}</span>
              </div>
            ) : null}
            <ChatComposer
              onSubmit={submit}
              disabled={busy}
              busy={busy}
              placeholder="Ask LightRAG Domain"
              lightragDomains={lightragDomains}
              selectedDomainId={selectedDomainId}
              onDomainChange={setSelectedDomainId}
            />
          </div>
        </div>
      </section>
      <SidePanel
        open={sidePanelOpen}
        onOpenChange={setSidePanelOpen}
        ledger={sessionContextLedger}
        selectedEntryKey={sessionContextLedger.selectedEntryKey}
        activeAssistantMessageId={selectedAssistantMessageId ?? sessionContextLedger.activeAssistantMessageId}
        onFilterChange={(filter) =>
          setChatSessionState((session) => ({
            sessionContextLedger: setSessionContextFilter(session.sessionContextLedger, filter),
          }))
        }
        onEntrySelect={handleContextEntrySelect}
        onPinToggle={(entryKey, pinned) =>
          setChatSessionState((session) => ({
            sessionContextLedger: pinSessionContextEntry(session.sessionContextLedger, entryKey, pinned),
          }))
        }
        sourceNavigator={sourceNavigator}
        retrievalSummary={selectedTurnContext?.retrievalSummary}
        progressItems={activeProgressItems}
      />
    </main>
  );
}

type StateUpdate<T> = T | ((current: T) => T);

function resolveNext<T>(current: T, update: StateUpdate<T>) {
  return typeof update === "function" ? (update as (current: T) => T)(current) : update;
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "name" in error && error.name === "AbortError");
}

function isSynthesisConfigurationUnavailable(error: unknown): boolean {
  if (!(error instanceof APIError) || error.status !== 409) {
    return false;
  }
  const body = error.body;
  if (!body || typeof body !== "object" || !("detail" in body)) {
    return false;
  }
  const detail = body.detail;
  return Boolean(
    detail &&
      typeof detail === "object" &&
      "code" in detail &&
      detail.code === "SYNTHESIS_CONFIGURATION_UNAVAILABLE",
  );
}

export function sourceContextRequestForEntry(entry: SessionContextEntry): {
  domainId: string;
  nodeId: string;
  selectedTreeLabel: string;
} {
  return {
    domainId: entry.domainId,
    nodeId: nodeIdFromSourceLocator(entry.locator),
    selectedTreeLabel: entry.title,
  };
}

function toRetrieveLikeResponse(
  query: string,
  evidence: RetrieveResponse["evidence"],
  assets: RetrieveResponse["assets"],
): RetrieveResponse {
  return {
    query,
    mode: "semantic",
    evidence,
    assets,
  };
}

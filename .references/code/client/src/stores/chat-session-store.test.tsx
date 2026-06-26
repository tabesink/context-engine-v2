import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  clearSessionContextForDomain,
  clearSessionContextForNewChat,
  createId,
  getChatSessionState,
  setChatSessionState,
  useChatSessionStore,
} from "@/stores/chat-session-store";
import type { SessionContextLedger } from "@/lib/session-context-ledger";

function SessionStateKeys() {
  const keys = useChatSessionStore((session) => Object.keys(session).sort());
  return <pre>{JSON.stringify(keys)}</pre>;
}

describe("chat session store", () => {
  it("does not expose tab state in the session shape", () => {
    const markup = renderToStaticMarkup(<SessionStateKeys />);

    expect(markup).not.toContain("sidePanelTab");
  });

  it("clears ledger and inspector state on domain switch", () => {
    const originalConversation = createId("conv");
    const seededLedger: SessionContextLedger = {
      domainId: "domain-a",
      frames: [],
      entries: {},
      filter: "pinned",
      selectedEntryKey: "entry-1",
      activeAssistantMessageId: "assistant-1",
      trimmedUnpinnedCount: 2,
    };
    setChatSessionState({
      conversationId: originalConversation,
      messages: [{ id: "assistant-1", role: "assistant", content: "answer", createdAt: 1 }],
      activities: [{ id: "activity-1", label: "done", detail: "ok", createdAt: 1, status: "complete" }],
      sessionContextLedger: seededLedger,
      sourceNavigator: {
        loading: false,
        selectedNodeId: "chunk:doc-1:chunk-1",
      },
      selectedAssistantMessageId: "assistant-1",
      status: "streaming",
      lastError: "old error",
    });

    clearSessionContextForDomain("domain-b");

    const next = getChatSessionState();
    expect(next.sessionContextLedger.domainId).toBe("domain-b");
    expect(Object.keys(next.sessionContextLedger.entries)).toHaveLength(0);
    expect(next.sessionContextLedger.filter).toBe("all");
    expect(next.sourceNavigator.selectedNodeId).toBeUndefined();
    expect(next.selectedAssistantMessageId).toBeUndefined();
    expect(next.status).toBe("idle");
    expect(next.lastError).toBeUndefined();
    expect(next.messages).toHaveLength(1);
    expect(next.activities).toHaveLength(1);
    expect(next.conversationId).toBe(originalConversation);
  });

  it("clears conversation and ledger for a new chat", () => {
    setChatSessionState({
      conversationId: "conv-old",
      messages: [{ id: "assistant-1", role: "assistant", content: "answer", createdAt: 1 }],
      activities: [{ id: "activity-1", label: "done", detail: "ok", createdAt: 1, status: "complete" }],
      sessionContextLedger: {
        domainId: "domain-a",
        frames: [],
        entries: {
          "entry-1": {
            key: "entry-1",
            domainId: "domain-a",
            locator: {
              kind: "document",
              document_id: "doc-1",
              workspace_node_id: "document:doc-1",
            },
            kind: "text",
            title: "Doc",
            firstSeenAt: 1,
            lastSeenAt: 1,
            firstSeenTurnId: "assistant-1",
            seenInTurnIds: ["assistant-1"],
            hitCount: 1,
            pinned: false,
            relatedEvidenceIds: [],
            relatedAssetIds: [],
          },
        },
        filter: "this-answer",
        selectedEntryKey: "entry-1",
        activeAssistantMessageId: "assistant-1",
        trimmedUnpinnedCount: 0,
      },
      sourceNavigator: {
        loading: false,
        selectedNodeId: "document:doc-1",
      },
      selectedAssistantMessageId: "assistant-1",
      status: "error",
      lastError: "failed",
    });

    clearSessionContextForNewChat();

    const next = getChatSessionState();
    expect(next.messages).toHaveLength(0);
    expect(next.activities).toHaveLength(0);
    expect(next.sessionContextLedger.domainId).toBe("domain-a");
    expect(Object.keys(next.sessionContextLedger.entries)).toHaveLength(0);
    expect(next.sessionContextLedger.filter).toBe("all");
    expect(next.sourceNavigator.selectedNodeId).toBeUndefined();
    expect(next.selectedAssistantMessageId).toBeUndefined();
    expect(next.status).toBe("idle");
    expect(next.lastError).toBeUndefined();
    expect(next.conversationId).not.toBe("conv-old");
  });
});

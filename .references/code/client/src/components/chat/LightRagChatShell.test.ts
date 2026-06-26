import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sourceContextRequestForEntry } from "@/components/chat/LightRagChatShell";
import type { SessionContextEntry } from "@/lib/session-context-ledger";

describe("LightRagChatShell ledger contract", () => {
  it("no longer stores a per-turn sourceTree snapshot in assistant context updates", () => {
    const shellPath = join(process.cwd(), "src/components/chat/LightRagChatShell.tsx");
    const source = readFileSync(shellPath, "utf8");
    expect(source).not.toContain("sourceTree:");
  });

  it("uses /chat/turn/stream client helper for synthesis turns", () => {
    const shellPath = join(process.cwd(), "src/components/chat/LightRagChatShell.tsx");
    const source = readFileSync(shellPath, "utf8");
    expect(source).toContain("streamChatTurn(");
    expect(source).not.toContain("retrieveApi.retrieve(");
  });

  it("maps a ledger entry to workspace-context domain and node identifiers", () => {
    const entry: SessionContextEntry = {
      key: "entry-1",
      domainId: "domain-a",
      locator: {
        kind: "asset",
        document_id: "doc-1",
        asset_id: "figure-1",
        workspace_node_id: "asset:doc-1:figure-1",
      },
      kind: "figure",
      title: "Figure 1",
      firstSeenAt: 1,
      lastSeenAt: 1,
      firstSeenTurnId: "assistant-1",
      seenInTurnIds: ["assistant-1"],
      hitCount: 1,
      pinned: false,
      relatedEvidenceIds: [],
      relatedAssetIds: ["figure-1"],
    };

    expect(sourceContextRequestForEntry(entry)).toEqual({
      domainId: "domain-a",
      nodeId: "asset:doc-1:figure-1",
      selectedTreeLabel: "Figure 1",
    });
  });
});

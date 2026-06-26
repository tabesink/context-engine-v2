import type {
  RetrieveAsset,
  RetrieveEvidence,
  RetrieveResponse,
  SourceLocator,
} from "@/lib/api/retrieve";

const FIGURE_ASSET_PATTERN = /(^|[_-])(figure|image|img|plot|chart|diagram|photo|screenshot)([_-]|$)/i;
const TABLE_ASSET_PATTERN = /(^|[_-])(table|spreadsheet|csv|matrix)([_-]|$)/i;
const DATA_IMAGE_MARKDOWN_PATTERN = /!\[[^\]]*\]\(\s*data:image\/[^)]+\)/gi;
const CONTEXT_ROW_SNIPPET_LIMIT = 220;

export type SessionContextFilter = "all" | "this-answer" | "pinned";
export type SessionContextEntryKind = "text" | "figure" | "table";

export const DEFAULT_CONTEXT_LEDGER_LIMITS = {
  maxFrames: 50,
  maxEntries: 250,
} as const;

export type SessionContextLedgerLimits = {
  maxFrames: number;
  maxEntries: number;
};

export type RetrievalFrame = {
  id: string;
  assistantMessageId: string;
  domainId: string;
  query: string;
  createdAt: number;
  entryKeys: string[];
  retrievalSummary: string;
};

export type SessionContextEntry = {
  key: string;
  domainId: string;
  locator: SourceLocator;
  kind: SessionContextEntryKind;
  title: string;
  snippet?: string;
  firstSeenAt: number;
  lastSeenAt: number;
  firstSeenTurnId: string;
  seenInTurnIds: string[];
  hitCount: number;
  bestScore?: number | null;
  pinned: boolean;
  relatedEvidenceIds: string[];
  relatedAssetIds: string[];
};

export type SessionContextLedger = {
  domainId: string | null;
  frames: RetrievalFrame[];
  entries: Record<string, SessionContextEntry>;
  selectedEntryKey?: string;
  filter: SessionContextFilter;
  activeAssistantMessageId?: string;
  trimmedUnpinnedCount: number;
};

export type SessionContextRequestLifecycle = {
  currentRequestId?: string;
  activeDomainId?: string;
  ownerAssistantMessageId?: string;
  abortController?: AbortController;
};

export type LedgerEntrySeed = {
  locator: SourceLocator;
  kind: SessionContextEntryKind;
  title: string;
  snippet?: string;
  score?: number | null;
  relatedEvidenceIds: string[];
  relatedAssetIds: string[];
};

export type RetrievalFrameSeed = {
  frame: RetrievalFrame;
  entries: SessionContextEntry[];
};

export function createEmptySessionContextLedger(domainId: string | null = null): SessionContextLedger {
  return {
    domainId,
    frames: [],
    entries: {},
    filter: "all",
    trimmedUnpinnedCount: 0,
  };
}

export function createEmptyRequestLifecycle(): SessionContextRequestLifecycle {
  return {};
}

export function buildSessionContextEntryKey(domainId: string, locator: SourceLocator): string {
  return `${domainId}:${locator.kind}:${locator.document_id}:${getLocatorNativeId(locator)}`;
}

export function toRetrievalFrameSeed(params: {
  response: RetrieveResponse;
  domainId: string;
  frameId: string;
  assistantMessageId: string;
  createdAt?: number;
  retrievalSummary?: string;
}): RetrievalFrameSeed {
  const createdAt = params.createdAt ?? Date.now();
  const entrySeeds = responseToLedgerEntrySeeds(params.response);
  const entries = entrySeeds.map((seed) =>
    createSessionContextEntry({
      domainId: params.domainId,
      assistantMessageId: params.assistantMessageId,
      createdAt,
      seed,
    }),
  );
  const entryKeys = [...new Set(entries.map((entry) => entry.key))];

  return {
    frame: {
      id: params.frameId,
      assistantMessageId: params.assistantMessageId,
      domainId: params.domainId,
      query: params.response.query,
      createdAt,
      entryKeys,
      retrievalSummary:
        params.retrievalSummary ??
        `${params.response.evidence.length} evidence item${params.response.evidence.length === 1 ? "" : "s"} retrieved${
          params.response.assets.length ? ` and ${params.response.assets.length} assets` : ""
        }.`,
    },
    entries,
  };
}

export function mergeRetrievalFrameIntoLedger(params: {
  ledger: SessionContextLedger;
  frame: RetrievalFrame;
  entries: SessionContextEntry[];
  limits?: SessionContextLedgerLimits;
}): SessionContextLedger {
  const limits = normalizeLimits(params.limits);
  const nextEntries = { ...params.ledger.entries };
  for (const incomingEntry of params.entries) {
    const existingEntry = nextEntries[incomingEntry.key];
    nextEntries[incomingEntry.key] = existingEntry ? mergeSessionEntries(existingEntry, incomingEntry) : incomingEntry;
  }

  const nextFrames = [...params.ledger.frames, params.frame];
  const trimmedFrames = trimFrames(nextFrames, limits.maxFrames);
  const frameKeySet = new Set(trimmedFrames.flatMap((frame) => frame.entryKeys));
  const selectedEntryStillVisible = params.ledger.selectedEntryKey
    ? Boolean(nextEntries[params.ledger.selectedEntryKey])
    : false;
  const retainedEntries = retainEntriesByLimits(nextEntries, frameKeySet, limits.maxEntries);

  const nextSelectedEntryKey = selectedEntryStillVisible && retainedEntries.entries[params.ledger.selectedEntryKey!]
    ? params.ledger.selectedEntryKey
    : undefined;

  return {
    ...params.ledger,
    domainId: params.frame.domainId,
    frames: trimmedFrames,
    entries: retainedEntries.entries,
    selectedEntryKey: nextSelectedEntryKey,
    activeAssistantMessageId: params.frame.assistantMessageId,
    trimmedUnpinnedCount: params.ledger.trimmedUnpinnedCount + retainedEntries.trimmedUnpinnedCount,
  };
}

export function setSessionContextFilter(
  ledger: SessionContextLedger,
  filter: SessionContextFilter,
): SessionContextLedger {
  return { ...ledger, filter };
}

export function setSelectedLedgerEntry(
  ledger: SessionContextLedger,
  entryKey: string | undefined,
): SessionContextLedger {
  if (!entryKey || !ledger.entries[entryKey]) {
    return { ...ledger, selectedEntryKey: undefined };
  }
  return { ...ledger, selectedEntryKey: entryKey };
}

export function pinSessionContextEntry(
  ledger: SessionContextLedger,
  entryKey: string,
  pinned: boolean,
): SessionContextLedger {
  const entry = ledger.entries[entryKey];
  if (!entry || entry.pinned === pinned) return ledger;
  return {
    ...ledger,
    entries: {
      ...ledger.entries,
      [entryKey]: {
        ...entry,
        pinned,
      },
    },
  };
}

export function getFilteredSessionContextEntries(
  ledger: SessionContextLedger,
  activeAssistantMessageId: string | undefined = ledger.activeAssistantMessageId,
): SessionContextEntry[] {
  const allEntries = Object.values(ledger.entries).sort((left, right) => right.lastSeenAt - left.lastSeenAt);
  if (ledger.filter === "all") return allEntries;
  if (ledger.filter === "pinned") return allEntries.filter((entry) => entry.pinned);
  if (!activeAssistantMessageId) return [];
  return allEntries.filter((entry) => entry.seenInTurnIds.includes(activeAssistantMessageId));
}

export function clearLedgerForDomain(
  domainId: string | null,
): SessionContextLedger {
  return createEmptySessionContextLedger(domainId);
}

export function clearLedgerForNewChat(
  domainId: string | null,
): SessionContextLedger {
  return createEmptySessionContextLedger(domainId);
}

export function beginRequestLifecycle(params: {
  requestId: string;
  domainId: string;
  ownerAssistantMessageId: string;
  abortController: AbortController;
}): SessionContextRequestLifecycle {
  return {
    currentRequestId: params.requestId,
    activeDomainId: params.domainId,
    ownerAssistantMessageId: params.ownerAssistantMessageId,
    abortController: params.abortController,
  };
}

export function clearRequestLifecycle(): SessionContextRequestLifecycle {
  return {};
}

export function isStaleRequestResult(params: {
  lifecycle: SessionContextRequestLifecycle;
  requestId: string;
  domainId: string;
}): boolean {
  return (
    params.lifecycle.currentRequestId !== params.requestId ||
    params.lifecycle.activeDomainId !== params.domainId
  );
}

export function responseToLedgerEntrySeeds(response: RetrieveResponse): LedgerEntrySeed[] {
  const assetsByEvidenceId = new Map<string, string[]>();
  for (const asset of response.assets) {
    for (const evidenceId of asset.related_evidence_ids ?? []) {
      const current = assetsByEvidenceId.get(evidenceId) ?? [];
      current.push(asset.asset_id);
      assetsByEvidenceId.set(evidenceId, current);
    }
  }

  const evidenceSeeds = response.evidence.map((evidence) => evidenceToEntrySeed(evidence, assetsByEvidenceId));
  const assetSeeds = response.assets
    .filter((asset) => classifyAssetKind(asset) !== null)
    .map((asset) => assetToEntrySeed(asset));
  return [...evidenceSeeds, ...assetSeeds];
}

function evidenceToEntrySeed(
  evidence: RetrieveEvidence,
  assetsByEvidenceId: Map<string, string[]>,
): LedgerEntrySeed {
  return {
    locator: evidence.source,
    kind: "text",
    title: evidenceTitle(evidence),
    snippet: sanitizeContextRowSnippet(evidence.text),
    score: evidence.score ?? null,
    relatedEvidenceIds: [evidence.evidence_id],
    relatedAssetIds: assetsByEvidenceId.get(evidence.evidence_id) ?? [],
  };
}

function assetToEntrySeed(asset: RetrieveAsset): LedgerEntrySeed {
  const kind = classifyAssetKind(asset) ?? "figure";
  const page = asset.page_number ? ` - Page ${asset.page_number}` : "";
  const label = kind === "figure" ? "Figure" : "Table";
  const caption = asset.caption?.trim();
  const title = caption ? `${label}${page}: ${caption.slice(0, 72)}${caption.length > 72 ? "..." : ""}` : `${label}${page}`;
  return {
    locator: asset.source,
    kind,
    title,
    snippet: asset.caption ?? undefined,
    relatedEvidenceIds: [...(asset.related_evidence_ids ?? [])],
    relatedAssetIds: [asset.asset_id],
  };
}

function createSessionContextEntry(params: {
  domainId: string;
  assistantMessageId: string;
  createdAt: number;
  seed: LedgerEntrySeed;
}): SessionContextEntry {
  return {
    key: buildSessionContextEntryKey(params.domainId, params.seed.locator),
    domainId: params.domainId,
    locator: params.seed.locator,
    kind: params.seed.kind,
    title: params.seed.title,
    snippet: params.seed.snippet,
    firstSeenAt: params.createdAt,
    lastSeenAt: params.createdAt,
    firstSeenTurnId: params.assistantMessageId,
    seenInTurnIds: [params.assistantMessageId],
    hitCount: 1,
    bestScore: params.seed.score ?? null,
    pinned: false,
    relatedEvidenceIds: dedupe(params.seed.relatedEvidenceIds),
    relatedAssetIds: dedupe(params.seed.relatedAssetIds),
  };
}

function mergeSessionEntries(existingEntry: SessionContextEntry, incomingEntry: SessionContextEntry): SessionContextEntry {
  return {
    ...existingEntry,
    title: incomingEntry.title || existingEntry.title,
    snippet: incomingEntry.snippet || existingEntry.snippet,
    lastSeenAt: Math.max(existingEntry.lastSeenAt, incomingEntry.lastSeenAt),
    seenInTurnIds: dedupe([...existingEntry.seenInTurnIds, ...incomingEntry.seenInTurnIds]),
    hitCount: existingEntry.hitCount + 1,
    bestScore: bestScore(existingEntry.bestScore, incomingEntry.bestScore),
    relatedEvidenceIds: dedupe([...existingEntry.relatedEvidenceIds, ...incomingEntry.relatedEvidenceIds]),
    relatedAssetIds: dedupe([...existingEntry.relatedAssetIds, ...incomingEntry.relatedAssetIds]),
  };
}

function trimFrames(frames: RetrievalFrame[], maxFrames: number): RetrievalFrame[] {
  if (frames.length <= maxFrames) return frames;
  return frames.slice(frames.length - maxFrames);
}

function retainEntriesByLimits(
  entries: Record<string, SessionContextEntry>,
  frameKeySet: Set<string>,
  maxEntries: number,
): { entries: Record<string, SessionContextEntry>; trimmedUnpinnedCount: number } {
  const byLastSeenAsc = Object.values(entries)
    .filter((entry) => frameKeySet.has(entry.key))
    .sort((left, right) => left.lastSeenAt - right.lastSeenAt);

  const pinned = byLastSeenAsc.filter((entry) => entry.pinned);
  const unpinned = byLastSeenAsc.filter((entry) => !entry.pinned);
  const availableForUnpinned = Math.max(maxEntries - pinned.length, 0);
  const keptUnpinned = unpinned.slice(Math.max(unpinned.length - availableForUnpinned, 0));
  const kept = [...pinned, ...keptUnpinned];
  const keptByKey = new Map(kept.map((entry) => [entry.key, entry]));

  const retained: Record<string, SessionContextEntry> = {};
  for (const [key, entry] of Object.entries(entries)) {
    if (keptByKey.has(key)) {
      retained[key] = entry;
    }
  }

  return {
    entries: retained,
    trimmedUnpinnedCount: Math.max(unpinned.length - keptUnpinned.length, 0),
  };
}

function normalizeLimits(limits?: SessionContextLedgerLimits): SessionContextLedgerLimits {
  if (!limits) return DEFAULT_CONTEXT_LEDGER_LIMITS;
  return {
    maxFrames: Math.max(1, limits.maxFrames),
    maxEntries: Math.max(1, limits.maxEntries),
  };
}

function classifyAssetKind(asset: RetrieveAsset): SessionContextEntryKind | null {
  if (TABLE_ASSET_PATTERN.test(asset.asset_type ?? "")) return "table";
  if (
    FIGURE_ASSET_PATTERN.test(asset.asset_type ?? "") ||
    /image/i.test(asset.thumbnail_url ?? "") ||
    /image/i.test(asset.url ?? "")
  ) {
    return "figure";
  }
  return null;
}

function getLocatorNativeId(locator: SourceLocator): string {
  switch (locator.kind) {
    case "chunk":
      return locator.chunk_id;
    case "section":
      return locator.section_id;
    case "page":
      return String(locator.page_number);
    case "asset":
      return locator.asset_id;
    case "document":
      return locator.document_id;
  }
}

function evidenceTitle(evidence: RetrieveEvidence): string {
  const title = evidence.document_title || evidence.section_title;
  if (title?.trim()) return title.trim();
  const sourcePath = evidence.source_path?.trim();
  if (sourcePath && !isGeneratedSourcePath(sourcePath)) return sourcePath;
  return "Retrieved evidence";
}

function isGeneratedSourcePath(sourcePath: string): boolean {
  return sourcePath.includes("#chunk-") || /^[0-9a-f-]{32,}$/i.test(sourcePath);
}

function sanitizeContextRowSnippet(text: string | null | undefined): string | undefined {
  const cleaned = (text ?? "")
    .replace(DATA_IMAGE_MARKDOWN_PATTERN, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return undefined;
  if (cleaned.length <= CONTEXT_ROW_SNIPPET_LIMIT) return cleaned;
  return `${cleaned.slice(0, CONTEXT_ROW_SNIPPET_LIMIT - 1).trimEnd()}...`;
}

function bestScore(current: number | null | undefined, incoming: number | null | undefined): number | null {
  if (current == null) return incoming ?? null;
  if (incoming == null) return current;
  return Math.max(current, incoming);
}

function dedupe<T>(items: T[]): T[] {
  return [...new Set(items)];
}

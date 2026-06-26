export type RetrievalQueryMode = "auto" | "semantic" | "navigation" | "hybrid";

export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: number;
  error?: string;
};

export type ActivityEntry = {
  id: string;
  label: string;
  detail: string;
  createdAt: number;
  status: "pending" | "complete" | "error";
};

export type ConversationHistoryItem = {
  role: ChatRole;
  content: string;
};

export type RetrievalSettings = {
  mode: RetrievalQueryMode;
  top_k?: number;
  ids?: string[];
};

export type LightRagDomain = {
  domain_id: string;
  workspace: string;
  port: number;
  service: string;
  base_url: string;
  status?: string;
  is_healthy?: boolean;
  lifecycle?: "running" | "starting" | "stopped" | "needs_setup" | "degraded" | "error" | "deleting";
  health?: "healthy" | "degraded" | "unknown" | "not_applicable";
  is_default?: boolean;
  available?: boolean;
  unavailable_reason?: string | null;
  registry_available?: boolean;
  lifecycle_state?: string | null;
  manifest_status?: string | null;
  management_state?: "managed" | "manifest_only" | "db_only" | string;
  reachability_reason?: string | null;
  provider_artifact_stale?: boolean;
  sources?: string[];
  reachability?: {
    ok?: boolean;
    code?: string | null;
    reason_code?: string | null;
    reason?: string | null;
    status_code?: number | null;
  } | null;
};

export type RetrievalChunkMetadata = {
  block_ids?: string[];
  artifact_refs?: string[];
  source_engine?: string;
  structure_status?: string;
  structure_version?: string;
  warnings?: string[];
  split_from_block_id?: string;
  [key: string]: unknown;
};

export type RetrievedChunk = {
  id: number;
  chunk_id?: string;
  content: string;
  file_path: string;
  full_doc_id?: string;
  source_type?: "vector" | "entity" | "relationship" | string;
  distance?: number;
  created_at?: number | string;
  tokens?: number;
  chunk_order_index?: number;
  page_start?: number;
  page_end?: number;
  section_path?: string;
  chunk_type?: string;
  artifact_manifest_path?: string;
  chunk_metadata?: RetrievalChunkMetadata;
};

export type RetrievalContext = {
  query: string;
  mode: RetrievalQueryMode;
  entities: Record<string, unknown>[];
  relationships: Record<string, unknown>[];
  chunks: RetrievedChunk[];
  retrieval_meta: Record<string, unknown>;
};

export type ContextPanelItem = {
  id: string;
  kind: "text" | "table" | "figure";
  title: string;
  content: string;
  page_start?: number | null;
  page_end?: number | null;
  section_path?: string | null;
  file_path?: string | null;
  chunk_id?: string | null;
  source_type?: string | null;
  document_id?: string | null;
  reference_id?: string | null;
  workspace_node_id?: string | null;
  score?: number | null;
  asset_id?: string | null;
  asset_type?: string | null;
  caption?: string | null;
  url?: string | null;
  thumbnail_url?: string | null;
  mime_type?: string | null;
  handles: Record<string, unknown>;
};

export type AssistantTurnContext = {
  assistantMessageId: string;
  contextItems: ContextPanelItem[];
  retrievalSummary: string;
  sourceTree?: SourceTreeSnapshot;
};

export type PipelineProgressStep =
  | "prepare"
  | "plan"
  | "retrieve"
  | "index"
  | "context"
  | "synthesize"
  | "stream"
  | "finalize";

export type PipelineProgressStatus = "running" | "complete" | "warning" | "failed";

export type PipelineProgressEvent = {
  event: "progress";
  assistant_message_id: string;
  step: PipelineProgressStep;
  status: PipelineProgressStatus;
  message: string;
};

export type SourceTreeItem = {
  name: string;
  kind?: string;
  children?: string[];
  handles?: Record<string, unknown>;
  retrieval_frame_ids?: string[];
};

export type SourceTreeSnapshot = {
  root_id: string;
  items: Record<string, SourceTreeItem>;
  expanded_item_ids?: string[];
};

export type WorkspaceContextBreadcrumbItem = {
  id?: string | null;
  kind: string;
  title: string;
};

export type WorkspaceContextDocument = {
  document_id: string;
  title: string;
  filename?: string | null;
  content_type?: string | null;
  status?: string | null;
  source_path?: string | null;
};

export type WorkspaceContextAsset = {
  asset_id: string;
  document_id: string;
  asset_type: string;
  title: string;
  caption?: string | null;
  page_number?: number | null;
  section_id?: string | null;
  url?: string | null;
  thumbnail_url?: string | null;
  mime_type?: string | null;
  metadata: Record<string, unknown>;
};

export type WorkspaceSourceContext = {
  node_id: string;
  kind: "domain" | "document" | "section" | "page" | "chunk" | "asset";
  title: string;
  domain_id: string;
  breadcrumb: WorkspaceContextBreadcrumbItem[];
  document?: WorkspaceContextDocument | null;
  section_id?: string | null;
  page_number?: number | null;
  page_start?: number | null;
  page_end?: number | null;
  chunk_id?: string | null;
  asset_id?: string | null;
  summary?: string | null;
  text?: string | null;
  assets: WorkspaceContextAsset[];
  metadata: Record<string, unknown>;
};

export type SourceNavigatorState = {
  selectedDomainId?: string;
  selectedNodeId?: string;
  selectedTreeLabel?: string;
  context?: WorkspaceSourceContext;
  loading: boolean;
  error?: string;
};

export type BackendStreamEvent =
  | {
      event: "metadata";
      conversation_id: string;
      user_message_id: string;
      assistant_message_id: string;
    }
  | {
      event: "context";
      conversation_id: string;
      user_message_id: string;
      assistant_message_id: string;
      retrieval_frame_id: string | null;
      source_tree: SourceTreeSnapshot;
      context_items: ContextPanelItem[];
      retrieval_summary: string;
    }
  | PipelineProgressEvent
  | {
      event: "token";
      text: string;
    }
  | {
      event: "done";
      status: "completed" | "failed" | "cancelled";
    }
  | {
      event: "error";
      message: string;
    };

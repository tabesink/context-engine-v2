import { apiRequest } from "@/lib/api/client";
import type { RetrievalSettings } from "@/types/chat";

export type RetrievalMode = "auto" | "semantic" | "navigation" | "hybrid";
export const SUPPORTED_RETRIEVAL_MODES = ["auto", "semantic", "navigation", "hybrid"] as const satisfies readonly RetrievalMode[];

export type RetrieveRequest = {
  query: string;
  mode?: RetrievalMode;
  document_ids?: string[] | null;
  lightrag_domain_id?: string | null;
  top_k?: number;
  include_debug?: boolean;
  include_assets?: boolean;
  include_thumbnails?: boolean;
  max_assets?: number;
};

export type SourceLocator =
  | {
      kind: "chunk";
      document_id: string;
      chunk_id: string;
      workspace_node_id: string;
    }
  | {
      kind: "section";
      document_id: string;
      section_id: string;
      workspace_node_id: string;
    }
  | {
      kind: "page";
      document_id: string;
      page_number: number;
      workspace_node_id: string;
    }
  | {
      kind: "asset";
      document_id: string;
      asset_id: string;
      workspace_node_id: string;
    }
  | {
      kind: "document";
      document_id: string;
      workspace_node_id: string;
    };

export type AssetSourceLocator = Extract<SourceLocator, { kind: "asset" }>;

export type RetrieveEvidence = {
  evidence_id: string;
  source: SourceLocator;
  document_id: string;
  source_engine: string;
  text: string;
  score?: number | null;
  page_start?: number | null;
  page_end?: number | null;
  section_title?: string | null;
  source_path?: string | null;
  document_title?: string | null;
  chunk_id?: string | null;
  reference_id?: string | null;
  workspace_node_id?: string | null;
  metadata: Record<string, unknown>;
};

export type RetrieveAsset = {
  asset_id: string;
  document_id: string;
  asset_type: string;
  source: AssetSourceLocator;
  caption?: string | null;
  page_number?: number | null;
  url: string;
  thumbnail_url?: string | null;
  related_evidence_ids: string[];
};

export type RetrieveResponse = {
  query: string;
  mode: RetrievalMode;
  evidence: RetrieveEvidence[];
  assets: RetrieveAsset[];
  debug?: Record<string, unknown> | null;
};

export const retrieveApi = {
  retrieve(request: RetrieveRequest, options: RequestInit = {}) {
    return apiRequest<RetrieveResponse>("/retrieve", {
      ...options,
      method: "POST",
      body: JSON.stringify(request),
    });
  },
};

export function toRetrievalMode(mode: RetrievalSettings["mode"]): RetrievalMode {
  return mode;
}

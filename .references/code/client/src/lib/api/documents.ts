import { apiRequest, getAccessToken, resolveApiBase } from "@/lib/api/client";
import type { ProcessingStatusResponse } from "@/lib/api/admin-documents";

export type DocumentStatus = "uploaded" | "indexing" | "ready" | "failed" | "deleted";

export type DocumentsPaginatedRequest = {
  page: number;
  page_size: number;
  sort_field: "created_at" | "updated_at" | "id" | "file_path";
  sort_direction: "asc" | "desc";
  status_filter?: string | null;
  status_filters?: string[] | null;
  q?: string | null;
};

export type DocumentTableRow = {
  id: string;
  file_path: string;
  filename: string;
  content_type?: string | null;
  content_summary: string;
  content_length: number | null;
  status: DocumentStatus | string;
  created_at: string;
  updated_at: string;
  chunks_count: number | null;
  error_msg: string | null;
  metadata: Record<string, unknown>;
  operation_id?: string | null;
  processing?: {
    stage?: string | null;
    message?: string | null;
    lifecycle_state?: string;
    lightrag_started?: boolean;
    can_retry?: boolean;
    can_cancel?: boolean;
    is_stale?: boolean;
    operation_status?: string | null;
    updated_at?: string;
  };
};

export type DocumentsPaginatedResponse = {
  documents: DocumentTableRow[];
  pagination: {
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
    has_next: boolean;
    has_prev: boolean;
  };
  status_counts: Record<string, number>;
};

export function getDomainDocumentsPaginated(
  domainId: string,
  request: DocumentsPaginatedRequest,
): Promise<DocumentsPaginatedResponse> {
  return apiRequest<DocumentsPaginatedResponse>(
    `/lightrag/domains/${encodeURIComponent(domainId)}/documents/paginated`,
    {
      method: "POST",
      body: JSON.stringify(request),
    },
  );
}

export function getDocumentProcessingStatus(documentId: string): Promise<ProcessingStatusResponse> {
  return apiRequest<ProcessingStatusResponse>(`/documents/${encodeURIComponent(documentId)}/processing-status`, {
    method: "GET",
  });
}

export async function fetchDocumentPreviewBlob(documentId: string, init: RequestInit = {}) {
  const token = getAccessToken();
  const headers = new Headers(init.headers ?? {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/pdf");

  const response = await fetch(
    `${resolveApiBase()}/documents/${encodeURIComponent(documentId)}/preview`,
    {
      ...init,
      credentials: "include",
      headers,
    },
  );

  if (!response.ok) {
    throw new Error(`PDF preview request failed: ${response.status}`);
  }
  return response.blob();
}

import { APIError, apiRequest, getAccessToken, resolveApiBase } from "@/lib/api/client";

export type DocumentStatus = "uploaded" | "indexing" | "ready" | "failed" | "deleted";

export type AdminDocument = {
  id: string;
  filename: string;
  content_type: string;
  status: DocumentStatus;
  created_at: string;
  updated_at: string;
  metadata: Record<string, unknown>;
  error_message?: string | null;
};

export type AdminDocumentUploadResponse = {
  document: AdminDocument;
  operation_id?: string | null;
  operation?: {
    id: string;
    type: string;
    status: string;
    stage?: string | null;
    message?: string | null;
  } | null;
  status_url?: string | null;
};

const UPLOAD_STATUS_PATH_SUFFIX = "/processing-status";

export type AdminAuditLog = {
  id: number;
  event: string;
  target_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type ProcessingDocumentStatus = {
  document_id: string;
  filename: string;
  status: DocumentStatus;
  stage?: string | null;
  message?: string | null;
  lifecycle_state: string;
  lightrag_started: boolean;
  can_retry: boolean;
  can_cancel: boolean;
  is_stale: boolean;
  operation_id?: string | null;
  operation_status?: string | null;
  updated_at: string;
};

export type ProcessingStatusResponse = {
  document: ProcessingDocumentStatus;
  domain: ProcessingDomainStatus;
  diagnostics: {
    last_remote_status?: string | null;
    last_remote_check_at?: string | null;
    is_stale: boolean;
  };
};

export type ProcessingDomainStatus = {
  domain_id?: string | null;
  state?: string | null;
  is_busy: boolean;
  is_stale: boolean;
};

export type DomainDocumentsProcessingStatusResponse = {
  domain: ProcessingDomainStatus;
  documents: ProcessingDocumentStatus[];
};

export type DeleteDomainDocumentsResponse = {
  deleted: string[];
  failed: Array<{ id: string; error: string }>;
};

export const adminDocumentsApi = {
  list(limit = 500) {
    return apiRequest<AdminDocument[]>(`/admin/documents?limit=${limit}&offset=0`);
  },
  listAuditLogs(limit = 500) {
    return apiRequest<AdminAuditLog[]>(`/admin/audit-logs?limit=${limit}&offset=0`);
  },
  async uploadToDomain(
    file: File,
    lightragDomainId: string,
    options?: { signal?: AbortSignal },
  ): Promise<AdminDocumentUploadResponse> {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("lightrag_domain_id", lightragDomainId);

    const headers = new Headers();
    const token = getAccessToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    headers.set("Accept", "application/json");

    const response = await fetch(`${resolveApiBase()}/admin/documents/upload`, {
      method: "POST",
      headers,
      body: formData,
      credentials: "include",
      signal: options?.signal,
    });

    const payload = await readBody(response);
    if (!response.ok) {
      throw new APIError(extractDetail(payload) || `${response.status} ${response.statusText}`, response.status, payload);
    }
    return payload as AdminDocumentUploadResponse;
  },
  processingStatus(documentId: string) {
    return apiRequest<ProcessingStatusResponse>(
      `/admin/documents/${encodeURIComponent(documentId)}/processing-status`,
    );
  },
  processingStatusFromUpload(response: AdminDocumentUploadResponse) {
    const statusPath = getUploadProcessingStatusPath(response);
    if (statusPath) {
      return apiRequest<ProcessingStatusResponse>(statusPath);
    }
    const documentId = response.document?.id;
    if (documentId) {
      return apiRequest<ProcessingStatusResponse>(
        `/admin/documents/${encodeURIComponent(documentId)}/processing-status`,
      );
    }
    throw new Error("Upload response does not include a document identifier for status polling.");
  },
  domainProcessingStatus(domainId: string) {
    return apiRequest<ProcessingDomainStatus>(
      `/admin/lightrag/domains/${encodeURIComponent(domainId)}/processing-status`,
      { method: "GET" },
    );
  },
  domainDocumentsProcessingStatus(domainId: string) {
    return apiRequest<DomainDocumentsProcessingStatusResponse>(
      `/admin/lightrag/domains/${encodeURIComponent(domainId)}/documents/processing-status`,
      { method: "GET" },
    );
  },
  retryIngestion(documentId: string) {
    return apiRequest<AdminDocumentUploadResponse>(
      `/admin/documents/${encodeURIComponent(documentId)}/retry-ingestion`,
      { method: "POST" },
    );
  },
  cancelIngestion(documentId: string) {
    return apiRequest<{ document_id: string; operation_id: string; status: string }>(
      `/admin/documents/${encodeURIComponent(documentId)}/cancel-ingestion`,
      { method: "POST" },
    );
  },
  deleteDocument(documentId: string) {
    return apiRequest<AdminDocument>(`/admin/documents/${encodeURIComponent(documentId)}`, {
      method: "DELETE",
    });
  },
  deleteDomainDocuments(domainId: string, docIds: string[]) {
    return apiRequest<DeleteDomainDocumentsResponse>(
      `/admin/lightrag/domains/${encodeURIComponent(domainId)}/documents`,
      {
        method: "DELETE",
        body: JSON.stringify({ doc_ids: docIds }),
      },
    );
  },
};

export function getUploadProcessingStatusPath(response: AdminDocumentUploadResponse): string | null {
  const statusUrl = response.status_url;
  if (typeof statusUrl === "string" && statusUrl.length > 0) {
    if (statusUrl.startsWith("/admin/")) return statusUrl;
    if (statusUrl.startsWith("/") && statusUrl.endsWith(UPLOAD_STATUS_PATH_SUFFIX)) {
      return statusUrl;
    }
  }
  const documentId = response.document?.id;
  if (!documentId) return null;
  return `/admin/documents/${encodeURIComponent(documentId)}${UPLOAD_STATUS_PATH_SUFFIX}`;
}

export function parseDocumentStatus(value: unknown): DocumentStatus | null {
  if (value === "uploaded") return "uploaded";
  if (value === "indexing") return "indexing";
  if (value === "ready") return "ready";
  if (value === "failed") return "failed";
  if (value === "deleted") return "deleted";
  return null;
}

async function readBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }
  const text = await response.text();
  return text || null;
}

function extractDetail(body: unknown): string {
  if (typeof body === "string") return body;
  if (body && typeof body === "object" && "detail" in body) {
    if (typeof body.detail === "string") return body.detail;
    if (
      body.detail &&
      typeof body.detail === "object" &&
      "message" in body.detail &&
      typeof body.detail.message === "string"
    ) {
      return body.detail.message;
    }
  }
  return "";
}

import { beforeEach, describe, expect, it, vi } from "vitest";

import { adminDocumentsApi, getUploadProcessingStatusPath, parseDocumentStatus } from "@/lib/api/admin-documents";
import {
  fetchDocumentPreviewBlob,
  getDocumentProcessingStatus,
  getDomainDocumentsPaginated,
} from "@/lib/api/documents";

describe("documents API helpers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem: vi.fn(() => "document-token"),
        },
      },
    });
  });

  it("posts shared table reads to the selected LightRAG Domain", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          documents: [],
          pagination: {
            page: 1,
            page_size: 50,
            total_count: 0,
            total_pages: 0,
            has_next: false,
            has_prev: false,
          },
          status_counts: {},
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await getDomainDocumentsPaginated("fatigue", {
      page: 1,
      page_size: 50,
      sort_field: "updated_at",
      sort_direction: "desc",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/lightrag/domains/fatigue/documents/paginated",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          page: 1,
          page_size: 50,
          sort_field: "updated_at",
          sort_direction: "desc",
        }),
      }),
    );
    const headers = fetchMock.mock.calls[0]?.[1]?.headers;
    expect(headers).toBeInstanceOf(Headers);
    expect((headers as Headers).get("Authorization")).toBe("Bearer document-token");
    expect((headers as Headers).get("Content-Type")).toBe("application/json");
  });

  it("fetches document preview bytes with encoded path and PDF accept header", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("pdf-bytes", {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
    );

    await fetchDocumentPreviewBlob("doc/id with spaces");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/documents/doc%2Fid%20with%20spaces/preview",
      expect.objectContaining({
        credentials: "include",
      }),
    );
    const headers = fetchMock.mock.calls[0]?.[1]?.headers;
    expect(headers).toBeInstanceOf(Headers);
    expect((headers as Headers).get("Authorization")).toBe("Bearer document-token");
    expect((headers as Headers).get("Accept")).toBe("application/pdf");
  });

  it("sends selected IDs to the admin domain bulk-delete endpoint", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ deleted: ["doc-1"], failed: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await adminDocumentsApi.deleteDomainDocuments("fatigue", ["doc-1"]);

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/lightrag/domains/fatigue/documents",
      expect.objectContaining({
        method: "DELETE",
        body: JSON.stringify({ doc_ids: ["doc-1"] }),
      }),
    );
  });

  it("reads admin domain processing status for polling decisions", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          domain_id: "fatigue",
          state: "indexing",
          is_busy: true,
          is_stale: false,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await adminDocumentsApi.domainProcessingStatus("fatigue");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/lightrag/domains/fatigue/processing-status",
      expect.objectContaining({
        method: "GET",
      }),
    );
  });

  it("reads per-document processing status with lifecycle fields", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          document: {
            document_id: "doc-1",
            filename: "manual.txt",
            status: "indexing",
            stage: "parse_document_structure",
            message: "Parsing document structure",
            lifecycle_state: "parser",
            lightrag_started: false,
            can_retry: false,
            can_cancel: true,
            is_stale: false,
            operation_id: "op-1",
            operation_status: "running",
            updated_at: "2026-06-03T18:11:00Z",
          },
          domain: {
            domain_id: "fatigue",
            state: "ready",
            is_busy: true,
            is_stale: false,
          },
          diagnostics: {
            last_remote_status: "queued",
            last_remote_check_at: null,
            is_stale: false,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const body = await adminDocumentsApi.processingStatus("doc-1");

    expect(body.document.lifecycle_state).toBe("parser");
    expect(body.document.lightrag_started).toBe(false);
    expect(body.document.can_cancel).toBe(true);
    expect(body.diagnostics.is_stale).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/documents/doc-1/processing-status",
      expect.objectContaining({
        credentials: "include",
      }),
    );
  });

  it("parses document status values at the API boundary", () => {
    expect(parseDocumentStatus("indexing")).toBe("indexing");
    expect(parseDocumentStatus("archived")).toBeNull();
    expect(parseDocumentStatus(null)).toBeNull();
  });

  it("reads user document processing status for viewer table lifecycle rendering", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          document: {
            document_id: "doc-9",
            filename: "manual.txt",
            status: "uploaded",
            stage: "register_upload",
            message: "Queued for worker",
            lifecycle_state: "queued",
            lightrag_started: false,
            can_retry: false,
            can_cancel: true,
            is_stale: false,
            operation_id: "op-9",
            operation_status: "queued",
            updated_at: "2026-06-03T18:11:00Z",
          },
          domain: {
            domain_id: "fatigue",
            state: "indexing",
            is_busy: true,
            is_stale: false,
          },
          diagnostics: {
            last_remote_status: null,
            last_remote_check_at: null,
            is_stale: false,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const body = await getDocumentProcessingStatus("doc-9");

    expect(body.document.lifecycle_state).toBe("queued");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/documents/doc-9/processing-status",
      expect.objectContaining({
        method: "GET",
      }),
    );
  });

  it("reads domain document processing statuses for table projection", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          domain: {
            domain_id: "fatigue",
            state: "indexing",
            is_busy: true,
            is_stale: false,
          },
          documents: [
            {
              document_id: "doc-1",
              filename: "manual.txt",
              status: "indexing",
              stage: "poll_remote_indexing",
              message: "Waiting for LightRAG indexing",
              lifecycle_state: "remote_indexing",
              lightrag_started: true,
              can_retry: false,
              can_cancel: false,
              is_stale: false,
              operation_id: "op-1",
              operation_status: "queued",
              updated_at: "2026-06-03T18:11:00Z",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const body = await adminDocumentsApi.domainDocumentsProcessingStatus("fatigue");

    expect(body.documents[0]?.lifecycle_state).toBe("remote_indexing");
    expect(body.documents[0]?.lightrag_started).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/lightrag/domains/fatigue/documents/processing-status",
      expect.objectContaining({
        method: "GET",
      }),
    );
  });

  it("returns upload identifiers and a durable processing-status path contract", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          document: {
            id: "doc-1",
            filename: "manual.txt",
            content_type: "text/plain",
            status: "indexing",
            created_at: "2026-06-03T18:11:00Z",
            updated_at: "2026-06-03T18:11:00Z",
            metadata: {},
            error_message: null,
          },
          operation_id: "op-1",
          operation: {
            id: "op-1",
            type: "document_ingest",
            status: "queued",
            stage: "register_upload",
            message: "Registered upload for processing",
          },
          status_url: "/documents/doc-1/processing-status",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const body = await adminDocumentsApi.uploadToDomain(new File(["hello"], "manual.txt"), "fatigue");

    expect(body.document.id).toBe("doc-1");
    expect(body.operation_id).toBe("op-1");
    expect(body.operation?.id).toBe("op-1");
    expect(getUploadProcessingStatusPath(body)).toBe("/documents/doc-1/processing-status");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/documents/upload",
      expect.objectContaining({
        method: "POST",
      }),
    );
  });

  it("passes AbortSignal when uploading to support pre-registration cancellation", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          document: {
            id: "doc-1",
            filename: "manual.txt",
            content_type: "text/plain",
            status: "indexing",
            created_at: "2026-06-03T18:11:00Z",
            updated_at: "2026-06-03T18:11:00Z",
            metadata: {},
            error_message: null,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const controller = new AbortController();

    await adminDocumentsApi.uploadToDomain(new File(["hello"], "manual.txt"), "fatigue", {
      signal: controller.signal,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/documents/upload",
      expect.objectContaining({
        method: "POST",
        signal: controller.signal,
      }),
    );
  });

  it("posts cancel ingestion for durable queued/running operations", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          document_id: "doc-1",
          operation_id: "op-1",
          status: "canceled",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const response = await adminDocumentsApi.cancelIngestion("doc-1");

    expect(response.status).toBe("canceled");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/documents/doc-1/cancel-ingestion",
      expect.objectContaining({
        method: "POST",
      }),
    );
  });

  it("surfaces structured upload validation details from error payloads", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: {
            code: "lightrag_domain_unreachable",
            message: "Selected domain is not reachable from this runtime network.",
          },
        }),
        { status: 503, statusText: "Service Unavailable", headers: { "content-type": "application/json" } },
      ),
    );

    await expect(adminDocumentsApi.uploadToDomain(new File(["hello"], "manual.txt"), "fatigue")).rejects.toMatchObject({
      status: 503,
      message: "Selected domain is not reachable from this runtime network.",
    });
  });
});

"use client";

import * as React from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { RoutePageShell } from "@/components/layout/route-page-chrome";
import { DocumentLibraryHeaderActions } from "@/features/documents/DocumentLibraryToolbar";
import {
  adminDocumentsApi,
  parseDocumentStatus,
  type ProcessingDocumentStatus,
} from "@/lib/api/admin-documents";
import {
  getDocumentProcessingStatus,
  getDomainDocumentsPaginated,
  type DocumentTableRow,
  type DocumentsPaginatedRequest,
  type DocumentsPaginatedResponse,
} from "@/lib/api/documents";
import { errorMessage as getErrorMessage } from "@/lib/utils";
import { selectIsAdmin, useAuthStore } from "@/stores/auth-store";
import { useLightRagDomainStore } from "@/stores/lightrag-domain-store";
import { DocumentLibraryTable, type DocumentLibraryStatusFilter } from "@/features/documents/DocumentTable";
import { DocumentPreviewPanel } from "@/features/documents/DocumentPreviewPanel";
import { DocumentUploadDialog, type ActiveDocumentUpload } from "@/features/documents/DocumentUploadDialog";

const activeStatuses = new Set(["uploaded", "indexing"]);
const activeLifecycleStates = new Set(["queued", "parser", "lightrag_submission", "remote_indexing"]);

export function DocumentRoute() {
  const isAdmin = useAuthStore(selectIsAdmin);
  const selectedDomainId = useLightRagDomainStore((state) => state.selectedDomainId);
  const selectedDomain = useLightRagDomainStore((state) => state.selectedDomain);
  const domainStatus = useLightRagDomainStore((state) => state.status);
  const domainError = useLightRagDomainStore((state) => state.error);
  const loadDomains = useLightRagDomainStore((state) => state.loadDomains);
  const [rows, setRows] = React.useState<DocumentTableRow[]>([]);
  const [pagination, setPagination] = React.useState<DocumentsPaginatedResponse["pagination"] | null>(null);
  const [statusCounts, setStatusCounts] = React.useState<Record<string, number>>({});
  const [domainBusy, setDomainBusy] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<DocumentLibraryStatusFilter>("all");
  const [sort, setSort] = React.useState<Pick<DocumentsPaginatedRequest, "sort_field" | "sort_direction">>({
    sort_field: "updated_at",
    sort_direction: "desc",
  });
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = React.useState(false);
  const [activeUpload, setActiveUpload] = React.useState<ActiveDocumentUpload | null>(null);
  const [previewDocumentId, setPreviewDocumentId] = React.useState<string | null>(null);
  const previewReturnFocusRef = React.useRef<HTMLElement | null>(null);
  const loadGenerationRef = React.useRef(0);

  const selectedUploadDomain = React.useMemo(
    () =>
      selectedDomain
        ? {
            id: selectedDomain.domain_id,
            display_name: selectedDomain.workspace || selectedDomain.domain_id,
          }
        : null,
    [selectedDomain],
  );
  const previewDocument = React.useMemo(() => {
    if (!previewDocumentId) return null;
    const nextPreviewDocument = rows.find((row) => row.id === previewDocumentId);
    if (!nextPreviewDocument || !isPreviewableRow(nextPreviewDocument)) {
      return null;
    }
    return nextPreviewDocument;
  }, [previewDocumentId, rows]);

  React.useEffect(() => {
    if (domainStatus === "idle") void loadDomains();
  }, [domainStatus, loadDomains]);

  const loadDocuments = React.useCallback(
    async ({ quiet = false }: { quiet?: boolean } = {}) => {
      if (!selectedDomainId) {
        setRows([]);
        setPagination(null);
        setDomainBusy(false);
        setLoading(false);
        return;
      }
      const generation = loadGenerationRef.current + 1;
      loadGenerationRef.current = generation;
      if (!quiet) setLoading(true);
      setError(null);
      try {
        const trimmedQuery = query.trim();
        const statusFilterRequest = statusFilterToRequest(statusFilter);
        const response = await getDomainDocumentsPaginated(selectedDomainId, {
          page,
          page_size: 50,
          sort_field: sort.sort_field,
          sort_direction: sort.sort_direction,
          ...statusFilterRequest,
          ...(trimmedQuery.length > 0 ? { q: trimmedQuery } : {}),
        });
        if (loadGenerationRef.current !== generation) return;

        let processingStatus: Awaited<ReturnType<typeof adminDocumentsApi.domainProcessingStatus>> | null = null;
        let domainDocumentsStatus: Awaited<ReturnType<typeof adminDocumentsApi.domainDocumentsProcessingStatus>> | null = null;
        const processingMap = new Map<string, ProcessingDocumentStatus>();
        if (isAdmin) {
          try {
            [processingStatus, domainDocumentsStatus] = await Promise.all([
              adminDocumentsApi.domainProcessingStatus(selectedDomainId),
              adminDocumentsApi.domainDocumentsProcessingStatus(selectedDomainId),
            ]);
          } catch {
            // Rows and pagination remain the source of truth even if enrichment temporarily fails.
          }
          if (loadGenerationRef.current !== generation) return;
          for (const status of domainDocumentsStatus?.documents ?? []) {
            processingMap.set(status.document_id, status);
          }
        } else {
          const viewerStatuses = await Promise.all(
            response.documents.map(async (row) => {
              try {
                const status = await getDocumentProcessingStatus(row.id);
                return status.document;
              } catch {
                return null;
              }
            }),
          );
          if (loadGenerationRef.current !== generation) return;
          for (const status of viewerStatuses) {
            if (!status) continue;
            processingMap.set(status.document_id, status);
          }
        }
        if (loadGenerationRef.current !== generation) return;
        const mergedRows = response.documents.map((row) => {
          const processing = processingMap.get(row.id);
          if (!processing) {
            return row;
          }
          return {
            ...row,
            operation_id: row.operation_id ?? processing.operation_id ?? null,
            processing: {
              stage: processing.stage,
              message: processing.message,
              lifecycle_state: processing.lifecycle_state,
              lightrag_started: processing.lightrag_started,
              can_retry: processing.can_retry,
              can_cancel: processing.can_cancel,
              is_stale: processing.is_stale,
              operation_status: processing.operation_status,
              updated_at: processing.updated_at,
            },
          };
        });
        setRows(mergedRows);
        setPagination(response.pagination);
        setStatusCounts(response.status_counts);
        setDomainBusy(
          isAdmin ? Boolean(processingStatus?.is_busy) : viewerStatusesBusy(processingMap),
        );
        setActiveUpload((current) => {
          if (!current) return null;
          const activeRow = mergedRows.find((row) => row.id === current.documentId);
          if (!activeRow) return current;
          const lifecycleState = activeRow?.processing?.lifecycle_state;
          if (lifecycleState && isTerminalLifecycleState(lifecycleState)) {
            return null;
          }
          if (!activeRow.processing) return current;
          const documentStatus =
            parseDocumentStatus(activeRow.status) ?? current.processingStatus?.document.status ?? "uploaded";
          return {
            ...current,
            operationId: activeRow.operation_id ?? current.operationId,
            processingStatus: {
              document: {
                document_id: activeRow.id,
                filename: activeRow.filename,
                status: documentStatus,
                stage: activeRow.processing.stage ?? null,
                message: activeRow.processing.message ?? null,
                lifecycle_state: activeRow.processing.lifecycle_state ?? "queued",
                lightrag_started: Boolean(activeRow.processing.lightrag_started),
                can_retry: Boolean(activeRow.processing.can_retry),
                can_cancel: Boolean(activeRow.processing.can_cancel),
                is_stale: Boolean(activeRow.processing.is_stale),
                operation_id: activeRow.operation_id ?? null,
                operation_status: activeRow.processing.operation_status ?? null,
                updated_at: activeRow.processing.updated_at ?? activeRow.updated_at,
              },
              domain: {
                domain_id: selectedDomainId,
                state: processingStatus?.state ?? null,
                is_busy: Boolean(processingStatus?.is_busy),
                is_stale: Boolean(processingStatus?.is_stale),
              },
              diagnostics: current.processingStatus?.diagnostics ?? {
                is_stale: false,
                last_remote_check_at: null,
                last_remote_status: null,
              },
            },
          };
        });
        setSelectedIds((current) =>
          current.filter((selectedId) => response.documents.some((document) => document.id === selectedId)),
        );
      } catch (nextError) {
        if (loadGenerationRef.current !== generation) return;
        setError(getErrorMessage(nextError, "Failed to load documents"));
      } finally {
        if (loadGenerationRef.current === generation && !quiet) setLoading(false);
      }
    },
    [isAdmin, page, query, selectedDomainId, sort.sort_direction, sort.sort_field, statusFilter],
  );

  React.useEffect(() => {
    const task = window.setTimeout(() => void loadDocuments(), 0);
    return () => window.clearTimeout(task);
  }, [loadDocuments]);

  React.useEffect(() => {
    if (!selectedDomainId) return;
    const hasActiveRows = rows.some((row) => activeStatuses.has(row.status));
    const hasActiveLifecycleRows = rows.some((row) => activeLifecycleStates.has(row.processing?.lifecycle_state ?? ""));
    const hasActiveCounts = Object.entries(statusCounts).some(
      ([status, count]) => activeStatuses.has(status) && count > 0,
    );
    const activeUploadLifecycle = activeUpload?.processingStatus?.document.lifecycle_state ?? null;
    const hasActiveUpload = Boolean(activeUpload) && (!activeUploadLifecycle || !isTerminalLifecycleState(activeUploadLifecycle));
    if (!hasActiveRows && !hasActiveLifecycleRows && !hasActiveCounts && !domainBusy && !hasActiveUpload) return;
    const interval = window.setInterval(() => void loadDocuments({ quiet: true }), 4000);
    return () => window.clearInterval(interval);
  }, [activeUpload, domainBusy, loadDocuments, rows, selectedDomainId, statusCounts]);

  const deleteSelected = async () => {
    if (!selectedDomainId || selectedIds.length === 0) return;
    setError(null);
    setNotice(null);
    try {
      if (selectedIds.length === 1) {
        await adminDocumentsApi.deleteDocument(selectedIds[0]);
        setSelectedIds([]);
        setNotice("Deleted 1 document.");
        await loadDocuments({ quiet: true });
        return;
      }
      const response = await adminDocumentsApi.deleteDomainDocuments(selectedDomainId, selectedIds);
      setSelectedIds([]);
      setNotice(
        response.failed.length
          ? `Deleted ${response.deleted.length}; ${response.failed.length} failed.`
          : `Deleted ${response.deleted.length} document${response.deleted.length === 1 ? "" : "s"}.`,
      );
      await loadDocuments({ quiet: true });
    } catch (nextError) {
      setError(getErrorMessage(nextError, "Failed to delete selected documents"));
    }
  };

  const retry = async (documentId: string) => {
    setError(null);
    setNotice(null);
    try {
      await adminDocumentsApi.retryIngestion(documentId);
      setNotice("Document queued for retry.");
      await loadDocuments({ quiet: true });
    } catch (nextError) {
      setError(getErrorMessage(nextError, "Failed to retry ingestion"));
    }
  };

  const selectedDomainLabel = selectedDomain?.workspace || selectedDomain?.domain_id || "No LightRAG Domain";
  const displayedError = error ?? (domainStatus === "error" ? domainError ?? null : null);
  const handleDomainChange = () => {
    setSelectedIds([]);
    setPage(1);
    setQuery("");
    setStatusFilter("all");
    setActiveUpload(null);
    setPreviewDocumentId(null);
  };

  return (
    <RoutePageShell
      headingId="document-library-heading"
      title="Library"
      controlsAriaLabel="Document library controls"
      domainBusy={domainBusy}
      onDomainChange={handleDomainChange}
      trailing={
        <DocumentLibraryHeaderActions
          query={query}
          isAdmin={isAdmin}
          uploadDisabled={!selectedDomainId}
          onQueryChange={(nextQuery) => {
            setQuery(nextQuery);
            setPage(1);
          }}
          onUpload={() => setUploadOpen(true)}
        />
      }
      after={
        <>
          <DocumentPreviewPanel
            open={Boolean(previewDocument)}
            document={previewDocument}
            onOpenChange={(open) => {
              if (!open) {
                setPreviewDocumentId(null);
                const previousTrigger = previewReturnFocusRef.current;
                previewReturnFocusRef.current = null;
                if (previousTrigger) {
                  window.requestAnimationFrame(() => {
                    previousTrigger.focus();
                  });
                }
              }
            }}
          />

          {isAdmin ? (
            <DocumentUploadDialog
              open={uploadOpen}
              domain={selectedUploadDomain}
              onOpenChange={setUploadOpen}
              activeUpload={activeUpload}
              onActiveUploadChange={setActiveUpload}
              onUploaded={(upload) => {
                setActiveUpload({
                  documentId: upload.document.id,
                  operationId: upload.operation_id ?? upload.operation?.id ?? null,
                  uploadResponse: upload,
                  processingStatus: null,
                });
                const trimmedQuery = query.trim();
                const uploadedStatus = parseDocumentStatus(upload.document.status) ?? "uploaded";
                const uploadMatchesQuery =
                  trimmedQuery.length === 0 ||
                  upload.document.filename.toLowerCase().includes(trimmedQuery.toLowerCase()) ||
                  upload.document.id.toLowerCase().includes(trimmedQuery.toLowerCase());
                const shouldResetQuery = trimmedQuery.length > 0 && !uploadMatchesQuery;
                const shouldResetFilter = !statusFilterMatchesStatus(statusFilter, uploadedStatus);
                const shouldResetPage = page !== 1;
                if (shouldResetQuery) {
                  setQuery("");
                }
                if (shouldResetFilter) {
                  setStatusFilter("all");
                }
                if (shouldResetPage) {
                  setPage(1);
                }
                if (!shouldResetQuery && !shouldResetFilter && !shouldResetPage) {
                  void loadDocuments({ quiet: true });
                }
              }}
            />
          ) : null}
          <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
            <AlertDialogContent className="rounded-lg border-neutral-200 bg-white">
              <AlertDialogHeader>
                <AlertDialogTitle>Delete selected documents?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes {selectedIds.length} selected document{selectedIds.length === 1 ? "" : "s"} from{" "}
                  {selectedDomainLabel}. This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => {
                    setDeleteConfirmOpen(false);
                    void deleteSelected();
                  }}
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      }
    >
      {notice ? (
        <div className="border-b border-neutral-100 py-2">
          <p className="inline-flex items-center gap-2 rounded-md border border-emerald-200 bg-white px-2 py-1 text-xs text-emerald-700">
            <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
            {notice}
          </p>
        </div>
      ) : null}
      <div role="region" aria-labelledby="document-library-heading">
            <DocumentLibraryTable
              rows={rows}
              loading={loading}
              error={displayedError}
              isAdmin={isAdmin}
              selectedDomainLabel={selectedDomainLabel}
              previewedDocumentId={previewDocument?.id ?? null}
              sort={sort}
              statusFilter={statusFilter}
              statusCounts={statusCounts}
              onSortChange={(nextSort) => {
                setSort(nextSort);
                setPage(1);
              }}
              onStatusFilterChange={(nextFilter) => {
                setStatusFilter(nextFilter);
                setPage(1);
              }}
              onRetry={(documentId) => void retry(documentId)}
              onDeleteRow={(documentId) => {
                setSelectedIds([documentId]);
                setDeleteConfirmOpen(true);
              }}
              onPreview={(row, triggerElement) => {
                if (!isPreviewableRow(row)) return;
                previewReturnFocusRef.current = triggerElement ?? null;
                setPreviewDocumentId(row.id);
              }}
            />
          </div>
          {pagination && pagination.total_pages > 1 ? (
            <nav aria-label="Document table pagination" className="flex items-center justify-between border-t border-neutral-100 py-4">
              <p className="font-mono text-xs text-neutral-500">
                page {pagination.page} / {pagination.total_pages}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!pagination.has_prev}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!pagination.has_next}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </Button>
              </div>
            </nav>
          ) : null}
    </RoutePageShell>
  );
}

function isTerminalLifecycleState(state: string) {
  return state === "ready" || state === "failed" || state === "canceled";
}

function viewerStatusesBusy(processingMap: Map<string, ProcessingDocumentStatus>) {
  for (const status of processingMap.values()) {
    if (!isTerminalLifecycleState(status.lifecycle_state)) {
      return true;
    }
  }
  return false;
}

function isPreviewableRow(row: DocumentTableRow) {
  if (row.status !== "ready") return false;
  if (row.content_type?.toLowerCase() === "application/pdf") return true;
  return row.filename.toLowerCase().endsWith(".pdf") || row.file_path.toLowerCase().endsWith(".pdf");
}

function statusFilterToRequest(
  statusFilter: DocumentLibraryStatusFilter,
): Pick<DocumentsPaginatedRequest, "status_filter" | "status_filters"> {
  if (statusFilter === "ready") {
    return { status_filter: "ready" };
  }
  if (statusFilter === "processing") {
    return { status_filters: ["uploaded", "indexing"] };
  }
  if (statusFilter === "failed") {
    return { status_filter: "failed" };
  }
  return {};
}

function statusFilterMatchesStatus(filter: DocumentLibraryStatusFilter, status: string) {
  if (filter === "all") return true;
  if (filter === "processing") return status === "uploaded" || status === "indexing";
  return filter === status;
}


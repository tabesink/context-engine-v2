"use client";

import * as React from "react";
import { Check, Circle, FileText, Upload, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import {
  adminDocumentsApi,
  type AdminDocumentUploadResponse,
  type ProcessingStatusResponse,
} from "@/lib/api/admin-documents";
import { getUploadStageCopy } from "@/features/documents/upload-stage-copy";
import { errorMessage } from "@/lib/utils";

type LightRagDomainSummary = {
  id: string;
  display_name: string;
};

type DocumentUploadDialogProps = {
  open: boolean;
  domain: LightRagDomainSummary | null;
  onOpenChange: (open: boolean) => void;
  onUploaded: (upload: AdminDocumentUploadResponse) => void;
  activeUpload?: ActiveDocumentUpload | null;
  onActiveUploadChange?: (activeUpload: ActiveDocumentUpload | null) => void;
};

export type ActiveDocumentUpload = {
  documentId: string;
  operationId: string | null;
  uploadResponse: AdminDocumentUploadResponse;
  processingStatus?: ProcessingStatusResponse | null;
};

export function DocumentUploadDialog({
  open,
  domain,
  onOpenChange,
  onUploaded,
  activeUpload = null,
  onActiveUploadChange,
}: DocumentUploadDialogProps) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const uploadAbortControllerRef = React.useRef<AbortController | null>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [cancelingDurable, setCancelingDurable] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [validationFailed, setValidationFailed] = React.useState(false);
  const [result, setResult] = React.useState<AdminDocumentUploadResponse | null>(activeUpload?.uploadResponse ?? null);
  const [processingStatus, setProcessingStatus] = React.useState<ProcessingStatusResponse | null>(
    activeUpload?.processingStatus ?? null,
  );
  const durableResult = activeUpload?.uploadResponse ?? result;
  const durableProcessingStatus = activeUpload?.processingStatus ?? processingStatus;

  const syncActiveUpload = React.useCallback(
    (nextResult: AdminDocumentUploadResponse | null, nextStatus: ProcessingStatusResponse | null) => {
      if (!onActiveUploadChange) return;
      const documentId = nextResult?.document?.id ?? null;
      if (!nextResult || !documentId || !domain?.id) {
        onActiveUploadChange(null);
        return;
      }
      onActiveUploadChange({
        documentId,
        operationId: nextResult.operation_id ?? nextResult.operation?.id ?? null,
        uploadResponse: nextResult,
        processingStatus: nextStatus,
      });
    },
    [domain?.id, onActiveUploadChange],
  );

  const resetEphemeral = () => {
    setFile(null);
    setUploading(false);
    setError(null);
    setValidationFailed(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const resetDurable = () => {
    setResult(null);
    setProcessingStatus(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetEphemeral();
      if (!activeUpload) {
        resetDurable();
      }
    }
    onOpenChange(nextOpen);
  };

  const upload = async () => {
    if (!file || !domain) return;
    const controller = new AbortController();
    uploadAbortControllerRef.current = controller;
    setUploading(true);
    setError(null);
    setValidationFailed(false);
    try {
      const response = await adminDocumentsApi.uploadToDomain(file, domain.id, { signal: controller.signal });
      setResult(response);
      let nextStatus: ProcessingStatusResponse | null = null;
      if (response.document.id) {
        try {
          const status = await adminDocumentsApi.processingStatusFromUpload(response);
          setProcessingStatus(status);
          nextStatus = status;
        } catch {
          // Upload succeeded; route polling will refresh durable status shortly.
        }
      }
      syncActiveUpload(response, nextStatus);
      onUploaded(response);
    } catch (nextError) {
      if (isAbortError(nextError)) {
        setValidationFailed(false);
        setError("Upload canceled before registration.");
        return;
      }
      setValidationFailed(true);
      setResult(null);
      setProcessingStatus(null);
      setError(errorMessage(nextError, "Failed to upload document"));
    } finally {
      uploadAbortControllerRef.current = null;
      setUploading(false);
    }
  };

  React.useEffect(() => {
    const lifecycleState = durableProcessingStatus?.document.lifecycle_state;
    if (!activeUpload) return;
    if (!lifecycleState || !isTerminalLifecycleState(lifecycleState)) return;
    onActiveUploadChange?.(null);
  }, [activeUpload, durableProcessingStatus?.document.lifecycle_state, onActiveUploadChange]);

  React.useEffect(() => {
    if (!durableResult) return;
    if (durableProcessingStatus) return;
    void adminDocumentsApi
      .processingStatusFromUpload(durableResult)
      .then((status) => {
        setProcessingStatus(status);
        syncActiveUpload(durableResult, status);
      })
      .catch(() => undefined);
  }, [durableProcessingStatus, durableResult, syncActiveUpload]);

  const stageCopy = getUploadStageCopy({
    localState: validationFailed ? "validation_failed" : uploading ? "uploading" : durableResult ? undefined : "selected",
    status: durableProcessingStatus?.document.status || durableResult?.document.status,
    stage: durableProcessingStatus?.document.stage || durableResult?.operation?.stage,
    lifecycleState: durableProcessingStatus?.document.lifecycle_state,
    message: durableProcessingStatus?.document.message || durableResult?.operation?.message,
  });
  const lifecycleState = durableProcessingStatus?.document.lifecycle_state;
  const currentStage = durableProcessingStatus?.document.stage || durableResult?.operation?.stage || undefined;
  const localState = validationFailed ? "validation_failed" : uploading ? "uploading" : durableResult ? undefined : "selected";
  const hasUploadCard = Boolean(file || durableResult);
  const showProgressCard = Boolean(durableResult || uploading || validationFailed);
  const selectedFilename = file?.name || durableResult?.document.filename || "Document selected";
  const visualProgress = getVisualProgress({
    localState,
    uploading,
    validationFailed,
    hasDurableUpload: Boolean(durableResult),
    lifecycleState,
    stage: currentStage,
    status: durableProcessingStatus?.document.status || durableResult?.document.status,
  });
  const timelineRows = getTimelineRows({
    localState,
    uploading,
    validationFailed,
    hasDurableUpload: Boolean(durableResult),
    lifecycleState,
    stage: currentStage,
  });
  const canOfferQueuedCancel = Boolean(durableProcessingStatus?.document.can_cancel);
  const operationStatus = durableProcessingStatus?.document.operation_status;
  const isActiveDurableOperation = operationStatus === "queued" || operationStatus === "running";
  const showCancelUnavailableReason =
    Boolean(durableResult) &&
    !validationFailed &&
    !canOfferQueuedCancel &&
    isActiveDurableOperation &&
    (durableProcessingStatus?.document.lightrag_started || stageCopy.isLightragPhase);
  const hasRemoteTracking = Boolean(durableProcessingStatus?.diagnostics.last_remote_status);
  const rawRemoteStatus = durableProcessingStatus?.diagnostics.last_remote_status || null;
  const onTryAgain = () => {
    setValidationFailed(false);
    setError(null);
  };
  const clearLocalActiveUpload = () => {
    onActiveUploadChange?.(null);
    resetDurable();
    resetEphemeral();
  };
  const cancelBrowserUpload = () => {
    uploadAbortControllerRef.current?.abort();
  };
  const cancelDurableUpload = async () => {
    const documentId = durableResult?.document.id;
    if (!documentId) return;
    setCancelingDurable(true);
    setError(null);
    try {
      await adminDocumentsApi.cancelIngestion(documentId);
      clearLocalActiveUpload();
    } catch (nextError) {
      setError(errorMessage(nextError, "Failed to cancel queued upload"));
    } finally {
      setCancelingDurable(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          aria-describedby={undefined}
          className="max-h-[85vh] max-w-xl grid-rows-[auto,minmax(0,1fr),auto] gap-0 overflow-hidden rounded-lg border-neutral-200 bg-white p-0"
        >
          <DialogHeader className="border-b border-neutral-100 px-5 py-4">
            <DialogTitle className="text-base font-medium text-neutral-950">Upload document</DialogTitle>
            <DialogDescription className="sr-only">
              Upload a document to the selected domain and track each processing stage.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4">
            <div className="rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2">
              <p className="text-xs text-neutral-600">LightRAG Domain</p>
              <p className="mt-0.5 font-mono text-xs text-neutral-900">{domain?.id ?? "No domain selected"}</p>
            </div>
            {hasUploadCard ? (
              <div className="flex items-center gap-3 rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2">
                <Upload className="size-4 text-neutral-500" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-neutral-900" title={selectedFilename}>
                    {selectedFilename}
                  </p>
                  <p className="mt-0.5 text-xs text-neutral-600">
                    {domain?.id ? `Files are uploaded to ${domain.id}.` : "Create a domain to upload documents."}
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => fileInputRef.current?.click()}>
                  Choose another file
                </Button>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={0}
                className="flex w-full flex-col items-center justify-center rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-5 py-8 text-center transition-colors hover:border-neutral-400 hover:bg-neutral-100"
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
              >
                <Upload className="size-5 text-neutral-500" aria-hidden />
                <span className="mt-2 text-sm font-medium text-neutral-900">Drop or browse for a document</span>
                <span className="mt-1 text-xs text-neutral-600">
                  {domain?.id ? `Files are uploaded to ${domain.id}.` : "Create a domain to upload documents."}
                </span>
                <Button type="button" variant="outline" size="sm" className="mt-3 h-7 text-xs">
                  Browse files
                </Button>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />

            {showProgressCard ? (
              <div className="rounded-lg border border-neutral-200 bg-white">
                <div className="flex items-start gap-3 border-b border-neutral-100 px-4 py-3">
                  <FileText className="mt-0.5 size-4 text-neutral-500" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="break-all text-sm font-medium text-neutral-900">{durableResult?.document.filename || file?.name}</p>
                    <p className="mt-1 font-mono text-[11px] text-neutral-500">
                      {formatBytes(file?.size)} · {stageCopy.primaryLabel}
                    </p>
                    {stageCopy.rawStage ? (
                      <p
                        className="mt-1 truncate font-mono text-[11px] text-neutral-400"
                        title={stageCopy.rawMessage ?? undefined}
                      >
                        stage {stageCopy.rawStage}
                        {stageCopy.rawMessage ? ` · ${stageCopy.rawMessage}` : ""}
                      </p>
                    ) : null}
                  </div>
                  <Badge
                    variant="outline"
                    className={`rounded-md text-xs font-normal ${toneBadgeClass(stageCopy.stateTone)}`}
                  >
                    {stageCopy.statusLabel}
                  </Badge>
                </div>
                <div className="space-y-3 px-4 py-3">
                  <Progress
                    value={visualProgress}
                    aria-label="Document upload progress"
                    className="h-1.5 bg-neutral-100"
                    indicatorClassName={progressIndicatorClass(validationFailed, stageCopy.stateTone)}
                  />
                  <div className="space-y-2">
                    {timelineRows.map((row, index) => (
                      <TimelineRow key={row.label} label={row.label} state={row.state} isLast={index === timelineRows.length - 1} />
                    ))}
                  </div>
                  <div className="grid gap-1 text-[11px] text-neutral-500">
                    {durableResult?.document.id ? <p className="font-mono">document {durableResult.document.id}</p> : null}
                    {durableResult?.operation_id ? <p className="font-mono">operation {durableResult.operation_id}</p> : null}
                    {hasRemoteTracking ? <p className="font-mono">last remote status {rawRemoteStatus}</p> : null}
                    {durableProcessingStatus?.document.is_stale ? (
                      <p className="text-amber-700">Status is stale; waiting for worker or poller updates.</p>
                    ) : null}
                    {!validationFailed && durableResult ? (
                      <p>{stageCopy.isLightragPhase ? "LightRAG is involved in this stage." : "LightRAG has not started yet."}</p>
                    ) : null}
                    {showCancelUnavailableReason ? (
                      <p>Cancellation is unavailable after LightRAG submission starts.</p>
                    ) : null}
                  </div>
                  {validationFailed ? (
                    <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      <p className="font-medium">Validation failed before registration.</p>
                      <p className="mt-1">No document was registered.</p>
                      <p>LightRAG was not started.</p>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {error ? <p className="text-sm text-red-700">{error}</p> : null}
          </div>

          <DialogFooter className="border-t border-neutral-100 px-5 py-3">
            <Button type="button" variant="outline" size="sm" onClick={() => handleOpenChange(false)}>
              Close
            </Button>
            {validationFailed ? (
              <Button type="button" size="sm" onClick={onTryAgain}>
                Try again
              </Button>
            ) : null}
            {canOfferQueuedCancel ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => void cancelDurableUpload()}
                disabled={cancelingDurable}
              >
                {cancelingDurable ? "Canceling..." : "Cancel queued upload"}
              </Button>
            ) : null}
            {uploading && !durableResult ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={cancelBrowserUpload}
              >
                Cancel upload
              </Button>
            ) : null}
            <Button type="button" size="sm" disabled={!file || !domain || uploading} onClick={() => void upload()}>
              {uploading ? "Uploading..." : "Upload"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function TimelineRow({
  label,
  state,
  isLast,
}: {
  label: string;
  state: "done" | "active" | "pending" | "failed";
  isLast: boolean;
}) {
  const dotClass =
    state === "done"
      ? "bg-emerald-500"
      : state === "active"
        ? "bg-blue-500"
        : state === "failed"
          ? "bg-red-500"
          : "bg-neutral-300";
  return (
    <div data-state={state} className="flex items-center gap-2 text-xs text-neutral-600">
      <span className="relative flex shrink-0 items-center justify-center">
        {state === "done" ? (
          <Check className="size-3 text-emerald-600" aria-hidden />
        ) : state === "failed" ? (
          <X className="size-3 text-red-600" aria-hidden />
        ) : (
          <Circle className={`size-2 ${dotClass}`} fill="currentColor" />
        )}
        {!isLast ? <span className="absolute top-2.5 h-4.5 w-px bg-neutral-200" /> : null}
      </span>
      <span>{label}</span>
    </div>
  );
}

function formatBytes(value?: number) {
  if (!value) return "size n/a";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function isTerminalLifecycleState(state: string) {
  return state === "ready" || state === "failed" || state === "canceled";
}

function isAbortError(value: unknown): boolean {
  if (value instanceof DOMException && value.name === "AbortError") return true;
  if (value && typeof value === "object" && "name" in value) {
    return String(value.name) === "AbortError";
  }
  return false;
}

function toneBadgeClass(tone: "pending" | "active" | "ready" | "failed" | "canceled") {
  if (tone === "ready") return "border-emerald-200 text-emerald-700";
  if (tone === "failed") return "border-red-200 text-red-700";
  if (tone === "canceled") return "border-amber-200 text-amber-700";
  if (tone === "pending") return "border-neutral-200 text-neutral-600";
  return "border-blue-200 text-blue-700";
}

function progressIndicatorClass(
  validationFailed: boolean,
  tone: "pending" | "active" | "ready" | "failed" | "canceled",
) {
  if (validationFailed || tone === "failed") return "bg-red-500";
  if (tone === "ready") return "bg-emerald-500";
  if (tone === "canceled") return "bg-amber-500";
  return "bg-blue-500";
}

function getVisualProgress(input: {
  localState?: "selected" | "uploading" | "validation_failed";
  uploading: boolean;
  validationFailed: boolean;
  hasDurableUpload: boolean;
  lifecycleState?: string;
  stage?: string;
  status?: string;
}) {
  if (input.validationFailed) return 22;
  if (!input.hasDurableUpload) {
    if (input.localState === "uploading" || input.uploading) return 42;
    return 10;
  }
  if (input.status === "ready" || input.lifecycleState === "ready" || input.stage === "complete") return 100;
  if (input.status === "failed" || input.lifecycleState === "failed" || input.stage === "failed") return 76;
  if (input.lifecycleState === "remote_indexing" || input.stage === "poll_remote_indexing" || input.stage === "push_to_lightrag")
    return 88;
  if (input.lifecycleState === "lightrag_submission" || input.stage === "submit_to_lightrag") return 78;
  if (
    input.lifecycleState === "parser" ||
    input.stage === "validate_parser_provider" ||
    input.stage === "upload_to_parser_provider" ||
    input.stage === "parse_document_structure" ||
    input.stage === "normalize_canonical_structure" ||
    input.stage === "persist_canonical_structure"
  ) {
    return 52;
  }
  return 30;
}

function getTimelineRows(input: {
  localState?: "selected" | "uploading" | "validation_failed";
  uploading: boolean;
  validationFailed: boolean;
  hasDurableUpload: boolean;
  lifecycleState?: string;
  stage?: string;
}) {
  const steps = [
    "Uploading file",
    "Register document",
    "Queued for worker",
    "Parse structure",
    "Submit to LightRAG",
    "Waiting on LightRAG",
    "Ready",
  ] as const;
  const activeStep = getActiveStepIndex(input);
  return steps.map((label, index) => {
    if (activeStep === null) return { label, state: "pending" as const };
    if (input.validationFailed && index === activeStep) return { label, state: "failed" as const };
    if (input.validationFailed) return { label, state: index < activeStep ? ("done" as const) : ("pending" as const) };
    if (index < activeStep) return { label, state: "done" as const };
    if (index === activeStep) return { label, state: "active" as const };
    return { label, state: "pending" as const };
  });
}

function getActiveStepIndex(input: {
  localState?: "selected" | "uploading" | "validation_failed";
  uploading: boolean;
  validationFailed: boolean;
  hasDurableUpload: boolean;
  lifecycleState?: string;
  stage?: string;
}): number | null {
  if (input.validationFailed) return 1;
  if (!input.hasDurableUpload) {
    if (input.localState === "uploading" || input.uploading) return 0;
    return null;
  }
  if (input.lifecycleState === "ready" || input.stage === "complete") return 6;
  if (input.lifecycleState === "remote_indexing" || input.stage === "poll_remote_indexing" || input.stage === "push_to_lightrag")
    return 5;
  if (input.lifecycleState === "lightrag_submission" || input.stage === "submit_to_lightrag") return 4;
  if (
    input.lifecycleState === "parser" ||
    input.stage === "validate_parser_provider" ||
    input.stage === "upload_to_parser_provider" ||
    input.stage === "parse_document_structure" ||
    input.stage === "normalize_canonical_structure" ||
    input.stage === "persist_canonical_structure"
  ) {
    return 3;
  }
  if (input.lifecycleState === "queued" || input.stage === "register_upload") return 2;
  return 1;
}

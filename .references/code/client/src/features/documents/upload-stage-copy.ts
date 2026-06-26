export type UploadLocalState = "selected" | "uploading" | "validation_failed";

export type UploadStageCopyInput = {
  localState?: UploadLocalState;
  status?: string | null;
  lifecycleState?: string | null;
  stage?: string | null;
  message?: string | null;
  domainLabel?: string | null;
  isStale?: boolean;
};

export type UploadStageTone = "pending" | "active" | "ready" | "failed" | "canceled";

export type UploadStageCopy = {
  primaryLabel: string;
  statusLabel: string;
  stateTone: UploadStageTone;
  rawStage: string | null;
  rawMessage: string | null;
  hintLabel: string | null;
  staleHintLabel: string | null;
  isLightragPhase: boolean;
  isPreLightragPhase: boolean;
};

const STAGE_LABELS: Record<string, string> = {
  register_upload: "queued for processing",
  validate_parser_provider: "checking parser",
  upload_to_parser_provider: "checking parser",
  parse_document_structure: "parsing document",
  normalize_canonical_structure: "saving structure",
  persist_canonical_structure: "saving structure",
  submit_to_lightrag: "submitting to LightRAG",
  poll_remote_indexing: "waiting on LightRAG",
  push_to_lightrag: "waiting on LightRAG",
  complete: "ready",
  failed: "failed",
  canceled: "canceled",
};

const LIFECYCLE_LABELS: Record<string, string> = {
  queued: "queued for processing",
  parser: "parsing document",
  lightrag_submission: "submitting to LightRAG",
  remote_indexing: "waiting on LightRAG",
  ready: "ready",
  failed: "failed",
  canceled: "canceled",
};

function toneFromLabel(label: string): UploadStageTone {
  if (label === "ready") return "ready";
  if (label === "failed") return "failed";
  if (label === "canceled") return "canceled";
  if (label === "selected") return "pending";
  return "active";
}

function isLightragStage(stage: string | null): boolean {
  return stage === "submit_to_lightrag" || stage === "poll_remote_indexing" || stage === "push_to_lightrag";
}

function getHintLabel({
  localState,
  lifecycleState,
  rawStage,
  isLightragPhase,
  tone,
  domainLabel,
}: {
  localState?: UploadLocalState;
  lifecycleState?: string | null;
  rawStage: string | null;
  isLightragPhase: boolean;
  tone: UploadStageTone;
  domainLabel?: string | null;
}): string | null {
  if (localState) return null;
  if (tone !== "active" && tone !== "pending") return null;

  if (lifecycleState === "queued" || rawStage === "register_upload") {
    return "Worker has not started yet.";
  }

  if (!isLightragPhase) {
    return "Context Engine is building document structure before LightRAG.";
  }

  return domainLabel ? `Selected LightRAG Domain: ${domainLabel}` : "Selected LightRAG Domain is processing this document.";
}

export function getUploadStageCopy(input: UploadStageCopyInput): UploadStageCopy {
  const rawStage = input.stage ?? null;
  const rawMessage = input.message ?? null;

  if (input.localState === "validation_failed") {
    return {
      primaryLabel: "failed",
      statusLabel: "failed",
      stateTone: "failed",
      rawStage,
      rawMessage,
      hintLabel: null,
      staleHintLabel: null,
      isLightragPhase: false,
      isPreLightragPhase: true,
    };
  }

  if (input.localState === "uploading") {
    return {
      primaryLabel: "uploading file",
      statusLabel: "uploading",
      stateTone: "active",
      rawStage,
      rawMessage,
      hintLabel: null,
      staleHintLabel: null,
      isLightragPhase: false,
      isPreLightragPhase: true,
    };
  }

  if (input.localState === "selected") {
    return {
      primaryLabel: "selected",
      statusLabel: "selected",
      stateTone: "pending",
      rawStage,
      rawMessage,
      hintLabel: null,
      staleHintLabel: null,
      isLightragPhase: false,
      isPreLightragPhase: true,
    };
  }

  const stageLabel = rawStage ? STAGE_LABELS[rawStage] : undefined;
  const lifecycleLabel = input.lifecycleState ? LIFECYCLE_LABELS[input.lifecycleState] : undefined;
  const statusLabel = input.status === "ready" ? "ready" : input.status === "failed" ? "failed" : undefined;
  const primaryLabel = stageLabel ?? lifecycleLabel ?? statusLabel ?? "queued for processing";

  const tone = toneFromLabel(primaryLabel);
  const isLightragPhase =
    lifecycleLabel === "submitting to LightRAG" ||
    lifecycleLabel === "waiting on LightRAG" ||
    primaryLabel === "submitting to LightRAG" ||
    primaryLabel === "waiting on LightRAG" ||
    primaryLabel === "ready" ||
    isLightragStage(rawStage);
  const hintLabel = getHintLabel({
    localState: input.localState,
    lifecycleState: input.lifecycleState,
    rawStage,
    isLightragPhase,
    tone,
    domainLabel: input.domainLabel,
  });
  const staleHintLabel = input.isStale
    ? isLightragPhase
      ? "Remote indexing status may be stale."
      : "Worker status may be stale."
    : null;

  return {
    primaryLabel,
    statusLabel: tone === "ready" || tone === "failed" || tone === "canceled" ? primaryLabel : "processing",
    stateTone: tone,
    rawStage,
    rawMessage,
    hintLabel,
    staleHintLabel,
    isLightragPhase,
    isPreLightragPhase: !isLightragPhase,
  };
}

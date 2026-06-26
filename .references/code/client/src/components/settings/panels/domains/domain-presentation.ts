import type { KnowledgeGraphDomain } from "@/lib/api/knowledge-graph-admin";

import type {
  DomainGridItem,
  DomainLifecycle,
  DomainManagementState,
  DomainPresentation,
  DomainPrimaryAction,
} from "./types";

export function mapKnowledgeGraphDomainToGridItem(domain: KnowledgeGraphDomain): DomainGridItem {
  const lifecycleState = normalize(domain.lifecycle_state);
  const manifestStatus = normalize(domain.manifest_status);
  const unavailableReason = normalize(domain.unavailable_reason);
  const reachabilityReason = normalize(domain.reachability_reason) || normalizeReachabilityReason(domain);
  const health = normalizeHealth(domain.health, domain.is_healthy);
  const lifecycle = normalizeLifecycle(domain.lifecycle, domain.lifecycle_state, domain.manifest_status);

  return {
    id: domain.id,
    displayName: domain.display_name || domain.id,
    lifecycle,
    health,
    managementState: normalizeManagementState(domain.management_state),
    manifestStatus,
    lifecycleState,
    reachabilityReason,
    unavailableReason,
    documentCount: null,
    hostPort: typeof domain.host_port === "number" ? domain.host_port : null,
    embeddingModel: domain.embedding?.model ?? null,
    embeddingDimensions: domain.embedding?.dimensions ?? null,
    canApplyProviderConfig: domain.provider_artifact_stale ?? hasProviderConfigIssue(domain.artifact_diagnostics),
    updatedAt: null,
  };
}

export function getDomainPresentation(item: DomainGridItem): DomainPresentation {
  if (item.lifecycle === "running" && item.health === "healthy") {
    return withSharedFlags(item, {
      label: "Running",
      tone: "running",
      detail: "Healthy",
      primaryAction: "stop",
    });
  }

  if (item.lifecycle === "running" || item.lifecycle === "degraded") {
    return withSharedFlags(item, {
      label: "Needs attention",
      tone: "attention",
      detail: item.reachabilityReason || item.unavailableReason || "Reachability checks need attention",
      primaryAction: "details",
    });
  }

  if (item.lifecycle === "starting") {
    return {
      label: "Starting",
      tone: "running",
      detail: "Preparing runtime",
      primaryAction: "details",
      canDelete: false,
      canOpenOperations: true,
    };
  }

  if (item.lifecycle === "stopped") {
    return withSharedFlags(item, {
      label: "Stopped",
      tone: "neutral",
      detail: "Runtime is stopped",
      primaryAction: "start",
    });
  }

  if (item.lifecycle === "needs_setup") {
    return {
      label: "Needs setup",
      tone: "attention",
      detail: item.unavailableReason || "Provider configuration required",
      primaryAction: "configure",
      canDelete: true,
      canOpenOperations: false,
    };
  }

  if (item.lifecycle === "deleting") {
    return {
      label: "Removing",
      tone: "attention",
      detail: "Removing runtime and associated artifacts",
      primaryAction: "details",
      canDelete: false,
      canOpenOperations: true,
    };
  }

  const lifecycleDetail =
    item.lifecycleState || item.manifestStatus
      ? `Unknown lifecycle state (${item.lifecycleState || item.manifestStatus})`
      : "Domain runtime needs attention";
  return withSharedFlags(item, {
    label: "Needs attention",
    tone: "danger",
    detail: item.unavailableReason || lifecycleDetail,
    primaryAction: "details",
  });
}

export function primaryActionLabel(action: DomainPrimaryAction): string | null {
  switch (action) {
    case "start":
      return "Start";
    case "stop":
      return "Stop";
    case "configure":
      return "Configure";
    case "details":
      return "Details";
    default:
      return null;
  }
}

export function managementStateLabel(state: DomainManagementState): string {
  if (state === "manifest_only") return "Manifest only";
  if (state === "db_only") return "Lifecycle row only";
  if (state === "unknown") return "Unknown";
  return "Managed";
}

function withSharedFlags(
  item: DomainGridItem,
  base: Pick<DomainPresentation, "label" | "tone" | "detail" | "primaryAction">,
): DomainPresentation {
  return {
    ...base,
    canDelete: true,
    canOpenOperations: item.managementState !== "db_only",
  };
}

function normalizeLifecycle(
  lifecycle: KnowledgeGraphDomain["lifecycle"],
  lifecycleState?: string | null,
  manifestStatus?: string | null,
): DomainLifecycle {
  if (lifecycle === "running" || lifecycle === "starting" || lifecycle === "stopped" || lifecycle === "needs_setup" || lifecycle === "degraded" || lifecycle === "error" || lifecycle === "deleting") {
    return lifecycle;
  }
  const fallback = normalize(lifecycleState) || normalize(manifestStatus);
  if (fallback === "running" || fallback === "running_unverified") return "running";
  if (fallback === "configuring" || fallback === "starting") return "starting";
  if (fallback === "stopped" || fallback === "configured") return "stopped";
  if (fallback === "needs_setup" || fallback === "setup_required") return "needs_setup";
  if (fallback === "archiving" || fallback === "deleting" || fallback === "purging") return "deleting";
  if (fallback === "failed" || fallback === "error") return "error";
  return "error";
}

function normalizeHealth(
  health: KnowledgeGraphDomain["health"],
  isHealthy: boolean | undefined,
): DomainGridItem["health"] {
  if (health === "healthy" || health === "degraded" || health === "unknown" || health === "not_applicable") return health;
  if (isHealthy === true) return "healthy";
  if (isHealthy === false) return "degraded";
  return "unknown";
}

function normalizeManagementState(value: string | undefined): DomainManagementState {
  if (value === "managed" || value === "manifest_only" || value === "db_only") return value;
  return "unknown";
}

function normalizeReachabilityReason(domain: KnowledgeGraphDomain): string | null {
  const reachability = domain.reachability;
  if (!reachability) return null;
  if (reachability.ok) return null;
  return normalize(reachability.reason_code) || normalize(reachability.code) || normalize(reachability.reason) || "unreachable";
}

function hasProviderConfigIssue(diagnostics: KnowledgeGraphDomain["artifact_diagnostics"]): boolean {
  if (!diagnostics) return false;
  const issues = diagnostics.issues ?? [];
  return issues.some((issue) => issue.startsWith("provider_"));
}

function normalize(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase();
  return normalized ? normalized : null;
}

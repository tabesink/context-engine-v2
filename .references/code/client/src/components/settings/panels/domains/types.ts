export type DomainLifecycle = "running" | "starting" | "stopped" | "needs_setup" | "degraded" | "error" | "deleting";

export type DomainHealth = "healthy" | "degraded" | "unknown" | "not_applicable";

export type DomainManagementState = "managed" | "manifest_only" | "db_only" | "unknown";

export type DomainGridItem = {
  id: string;
  displayName: string;
  lifecycle: DomainLifecycle;
  health: DomainHealth;
  managementState: DomainManagementState;
  manifestStatus: string | null;
  lifecycleState: string | null;
  reachabilityReason: string | null;
  unavailableReason: string | null;
  documentCount: number | null;
  hostPort: number | null;
  embeddingModel: string | null;
  embeddingDimensions: number | null;
  canApplyProviderConfig: boolean;
  updatedAt: string | null;
};

export type DomainTone = "neutral" | "running" | "attention" | "danger";

export type DomainPrimaryAction = "start" | "stop" | "configure" | "details" | null;

export type DomainPresentation = {
  label: string;
  tone: DomainTone;
  detail: string;
  primaryAction: DomainPrimaryAction;
  canDelete: boolean;
  canOpenOperations: boolean;
};

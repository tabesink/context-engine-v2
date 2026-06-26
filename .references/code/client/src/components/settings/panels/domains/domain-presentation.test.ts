import { describe, expect, it } from "vitest";

import type { KnowledgeGraphDomain } from "@/lib/api/knowledge-graph-admin";

import { getDomainPresentation, mapKnowledgeGraphDomainToGridItem, primaryActionLabel } from "./domain-presentation";

function buildDomain(overrides: Partial<KnowledgeGraphDomain> = {}): KnowledgeGraphDomain {
  return {
    id: "fatigue",
    display_name: "Fatigue Manuals",
    domain_id: "fatigue",
    workspace: "Fatigue Manuals",
    port: 9622,
    service: "fatigue",
    base_url: "",
    status: "running",
    is_healthy: true,
    lifecycle_state: "running",
    manifest_status: "running",
    management_state: "managed",
    lifecycle: "running",
    health: "healthy",
    unavailable_reason: null,
    reachability_reason: null,
    provider_artifact_stale: false,
    host_port: 9622,
    reachability: {
      ok: true,
      code: null,
      reason_code: null,
      reason: null,
      status_code: 200,
    },
    embedding: {
      profile_id: "embed-default",
      model: "text-embedding-3-large",
      dimensions: 3072,
    },
    ...overrides,
  };
}

describe("mapKnowledgeGraphDomainToGridItem", () => {
  it("maps first-class admin domain fields into DomainGridItem", () => {
    const mapped = mapKnowledgeGraphDomainToGridItem(
      buildDomain({
        status: "running",
        lifecycle_state: "running",
        manifest_status: "running",
        management_state: "manifest_only",
        lifecycle: "degraded",
        health: "degraded",
        unavailable_reason: "manual_probe_failed",
        reachability_reason: "connection_refused",
        host_port: 9624,
        reachability: {
          ok: false,
          code: "lightrag_domain_unreachable",
          reason_code: "connection_refused",
          reason: "Connection refused",
          status_code: 503,
        },
      }),
    );

    expect(mapped).toMatchObject({
      id: "fatigue",
      displayName: "Fatigue Manuals",
      lifecycle: "degraded",
      health: "degraded",
      managementState: "manifest_only",
      manifestStatus: "running",
      lifecycleState: "running",
      reachabilityReason: "connection_refused",
      unavailableReason: "manual_probe_failed",
      hostPort: 9624,
      embeddingModel: "text-embedding-3-large",
      embeddingDimensions: 3072,
      canApplyProviderConfig: false,
    });
  });

  it("marks provider-stale domains as applyable", () => {
    const mapped = mapKnowledgeGraphDomainToGridItem(
      buildDomain({
        provider_artifact_stale: true,
        artifact_diagnostics: {
          status: "stale",
          issues: ["provider_artifacts_stale"],
        },
      }),
    );

    expect(mapped.canApplyProviderConfig).toBe(true);
  });
});

describe("getDomainPresentation", () => {
  it("maps healthy running domains to Running with Stop", () => {
    const presentation = getDomainPresentation(mapKnowledgeGraphDomainToGridItem(buildDomain()));
    expect(presentation).toMatchObject({
      label: "Running",
      tone: "running",
      primaryAction: "stop",
      canDelete: true,
      canOpenOperations: true,
    });
  });

  it("maps running unreachable domains to attention state and Details", () => {
    const presentation = getDomainPresentation(
      mapKnowledgeGraphDomainToGridItem(
        buildDomain({
          status: "running",
          is_healthy: false,
          lifecycle: "degraded",
          health: "degraded",
          reachability_reason: "connection_refused",
          reachability: {
            ok: false,
            code: "lightrag_domain_unreachable",
            reason_code: "connection_refused",
            reason: "Connection refused",
            status_code: 503,
          },
        }),
      ),
    );

    expect(presentation).toMatchObject({
      label: "Needs attention",
      tone: "attention",
      primaryAction: "details",
      canDelete: true,
    });
  });

  it("maps stopped domains to Start", () => {
    const presentation = getDomainPresentation(
      mapKnowledgeGraphDomainToGridItem(
        buildDomain({
          status: "stopped",
          lifecycle_state: "stopped",
          manifest_status: "stopped",
          lifecycle: "stopped",
          health: "not_applicable",
          is_healthy: undefined,
          reachability: null,
        }),
      ),
    );

    expect(presentation).toMatchObject({
      label: "Stopped",
      tone: "neutral",
      primaryAction: "start",
    });
  });

  it("maps setup-needed domains to Configure", () => {
    const presentation = getDomainPresentation(
      mapKnowledgeGraphDomainToGridItem(
        buildDomain({
          status: "configured",
          lifecycle_state: "needs_setup",
          lifecycle: "needs_setup",
          health: "unknown",
          unavailable_reason: "embedding profile is not configured",
          management_state: "db_only",
          is_healthy: undefined,
          reachability: null,
        }),
      ),
    );

    expect(presentation).toMatchObject({
      label: "Needs setup",
      tone: "attention",
      primaryAction: "configure",
      canOpenOperations: false,
      canDelete: true,
    });
  });

  it("maps error domains to danger details", () => {
    const presentation = getDomainPresentation(
      mapKnowledgeGraphDomainToGridItem(
        buildDomain({
          status: "error",
          lifecycle_state: "failed",
          manifest_status: "failed",
          lifecycle: "error",
          health: "degraded",
          unavailable_reason: "runtime failed to initialize",
          is_healthy: false,
        }),
      ),
    );

    expect(presentation).toMatchObject({
      label: "Needs attention",
      tone: "danger",
      primaryAction: "details",
    });
  });

  it("maps deleting domains to removing with delete blocked", () => {
    const presentation = getDomainPresentation(
      mapKnowledgeGraphDomainToGridItem(
        buildDomain({
          status: "deleting",
          lifecycle_state: "removing",
          manifest_status: "delete_pending",
          lifecycle: "deleting",
          health: "unknown",
          is_healthy: undefined,
          reachability: null,
        }),
      ),
    );

    expect(presentation).toMatchObject({
      label: "Removing",
      tone: "attention",
      primaryAction: "details",
      canDelete: false,
    });
  });

  it("maps unknown states to safe attention copy", () => {
    const presentation = getDomainPresentation(
      mapKnowledgeGraphDomainToGridItem(
        buildDomain({
          status: "mystery_status",
          lifecycle_state: "mystery_state",
          manifest_status: "mystery_manifest_state",
          lifecycle: undefined,
          health: undefined,
          is_healthy: undefined,
          reachability: null,
        }),
      ),
    );

    expect(presentation.label).toBe("Needs attention");
    expect(presentation.primaryAction).toBe("details");
    expect(presentation.detail.toLowerCase()).toContain("unknown lifecycle");
  });
});

describe("primaryActionLabel", () => {
  it("returns user-facing action labels", () => {
    expect(primaryActionLabel("start")).toBe("Start");
    expect(primaryActionLabel("stop")).toBe("Stop");
    expect(primaryActionLabel("configure")).toBe("Configure");
    expect(primaryActionLabel("details")).toBe("Details");
    expect(primaryActionLabel(null)).toBeNull();
  });
});

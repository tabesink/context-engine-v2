import { beforeEach, describe, expect, it, vi } from "vitest";

import { knowledgeGraphAdminApi } from "@/lib/api/knowledge-graph-admin";

describe("knowledgeGraphAdminApi", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.NEXT_PUBLIC_LIGHTRAG_DEPLOY_CONTROL_URL;
  });

  it("requests reachability diagnostics and maps unified domain view fields", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          domains: [
            {
              id: "test4",
              display_name: "Test 4",
              host_port: 9624,
              status: "running_unverified",
              health_status: "unhealthy",
              is_default: true,
              available: true,
              unavailable_reason: "manual_probe_failed",
              registry_available: true,
              lifecycle_state: "running",
              manifest_status: "running",
              management_state: "manifest_only",
              lifecycle: "degraded",
              health: "degraded",
              reachability_reason: "connection_refused",
              provider_artifact_stale: true,
              sources: ["manifest"],
              reachability: {
                ok: false,
                code: "lightrag_domain_unreachable",
                reason_code: "connection_refused",
                reason: "Connection refused",
              },
              artifact_diagnostics: {
                status: "stale",
                issues: ["provider_artifacts_stale"],
              },
              embedding: {
                profile_id: "embed-default",
                model: "text-embedding-3-large",
                dimensions: 3072,
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const domains = await knowledgeGraphAdminApi.list();

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/lightrag-domains?include_reachability=true",
      expect.objectContaining({ credentials: "include" }),
    );
    expect(domains[0]).toMatchObject({
      id: "test4",
      domain_id: "test4",
      port: 9624,
      status: "running_unverified",
      is_healthy: false,
      available: true,
      unavailable_reason: "manual_probe_failed",
      registry_available: true,
      lifecycle_state: "running",
      manifest_status: "running",
      management_state: "manifest_only",
      lifecycle: "degraded",
      health: "degraded",
      reachability_reason: "connection_refused",
      provider_artifact_stale: true,
      sources: ["manifest"],
      host_port: 9624,
      embedding: {
        profile_id: "embed-default",
        model: "text-embedding-3-large",
        dimensions: 3072,
      },
      reachability: {
        ok: false,
        reason_code: "connection_refused",
      },
      artifact_diagnostics: {
        status: "stale",
        issues: ["provider_artifacts_stale"],
      },
    });
  });

  it("targets deployment-control API when configured", async () => {
    process.env.NEXT_PUBLIC_LIGHTRAG_DEPLOY_CONTROL_URL = "http://127.0.0.1:8011";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ domains: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await knowledgeGraphAdminApi.list();

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8011/admin/lightrag-domains?include_reachability=true",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("falls back to default API when deployment-control endpoint is unreachable", async () => {
    process.env.NEXT_PUBLIC_LIGHTRAG_DEPLOY_CONTROL_URL = "http://127.0.0.1:8011";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("connect ECONNREFUSED"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ domains: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    await knowledgeGraphAdminApi.list();

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "http://127.0.0.1:8011/admin/lightrag-domains?include_reachability=true",
      expect.objectContaining({ credentials: "include" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "http://127.0.0.1:8010/admin/lightrag-domains?include_reachability=true",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("does not fall back for mutating lifecycle actions when deployment-control is unreachable", async () => {
    process.env.NEXT_PUBLIC_LIGHTRAG_DEPLOY_CONTROL_URL = "http://127.0.0.1:8011";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("connect ECONNREFUSED"));

    await expect(knowledgeGraphAdminApi.up("abaqus")).rejects.toMatchObject({
      name: "APIError",
      status: 503,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8011/admin/lightrag-domains/abaqus/start",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("posts apply-provider-config to the deployment-control endpoint", async () => {
    process.env.NEXT_PUBLIC_LIGHTRAG_DEPLOY_CONTROL_URL = "http://127.0.0.1:8011";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ operation: "apply_provider_config", status: "succeeded" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await knowledgeGraphAdminApi.applyProviderConfig("abaqus");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8011/admin/lightrag-domains/abaqus/apply-provider-config",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
  });
});

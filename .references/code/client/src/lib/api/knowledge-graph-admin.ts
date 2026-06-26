import { APIError, apiRequest, getAccessToken, resolveApiBase } from "@/lib/api/client";
import type { LightRagDomain } from "@/types/chat";

export type CreateKnowledgeGraphDomainPayload = {
  domain_id: string;
  display_name?: string;
  host_port?: number;
  embedding_profile_id?: string;
};

export type KnowledgeGraphDomain = LightRagDomain & {
  id: string;
  display_name: string;
  host_port?: number;
  artifact_diagnostics?: ArtifactDiagnostics | null;
  embedding?: {
    profile_id: string;
    model: string;
    dimensions?: number | null;
  } | null;
};

type ArtifactDiagnostics = {
  status?: string | null;
  issues?: string[];
};

type AdminDomain = {
  id: string;
  display_name: string;
  host_port: number;
  status?: string;
  is_healthy?: boolean;
  is_default?: boolean;
  embedding?: {
    profile_id: string;
    model: string;
    dimensions?: number | null;
  } | null;
};

type FirstClassAdminDomain = {
  id: string;
  display_name: string;
  state?: string;
  health_status?: string | null;
  metadata?: Record<string, unknown> | null;
  host_port?: number | null;
  status?: string | null;
  is_healthy?: boolean | null;
  is_default?: boolean;
  available?: boolean;
  unavailable_reason?: string | null;
  registry_available?: boolean;
  lifecycle_state?: string | null;
  manifest_status?: string | null;
  management_state?: string;
  lifecycle?: LightRagDomain["lifecycle"];
  health?: LightRagDomain["health"];
  reachability_reason?: string | null;
  provider_artifact_stale?: boolean;
  sources?: string[];
  reachability?: LightRagDomain["reachability"];
  artifact_diagnostics?: ArtifactDiagnostics | null;
  embedding?: {
    profile_id?: string;
    model?: string;
    dimensions?: number | null;
  } | null;
};

export const knowledgeGraphAdminApi = {
  async list() {
    const payload = await deployControlApiRequest<{ domains: FirstClassAdminDomain[] }>(
      "/admin/lightrag-domains?include_reachability=true",
    );
    return payload.domains.map(toKnowledgeGraphDomainFromFirstClass);
  },
  async create(request: CreateKnowledgeGraphDomainPayload) {
    const domain = await deployControlApiRequest<AdminDomain>("/admin/lightrag-domains", {
      method: "POST",
      body: JSON.stringify(request),
      allowNetworkFallback: false,
    });
    return toKnowledgeGraphDomain(domain);
  },
  up(domainId: string) {
    return deployControlApiRequest(`/admin/lightrag-domains/${encodeURIComponent(domainId)}/start`, {
      method: "POST",
      allowNetworkFallback: false,
    });
  },
  down(domainId: string) {
    return deployControlApiRequest(`/admin/lightrag-domains/${encodeURIComponent(domainId)}/stop`, {
      method: "POST",
      allowNetworkFallback: false,
    });
  },
  applyProviderConfig(domainId: string) {
    return deployControlApiRequest(
      `/admin/lightrag-domains/${encodeURIComponent(domainId)}/apply-provider-config`,
      {
        method: "POST",
        allowNetworkFallback: false,
      },
    );
  },
  remove(domainId: string) {
    return deployControlApiRequest(`/admin/lightrag-domains/${encodeURIComponent(domainId)}`, {
      method: "DELETE",
      allowNetworkFallback: false,
    });
  },
};

type AdminRequestOptions = RequestInit & {
  auth?: boolean;
  allowNetworkFallback?: boolean;
};

function resolveDeployControlBase() {
  const configured = process.env.NEXT_PUBLIC_LIGHTRAG_DEPLOY_CONTROL_URL?.trim();
  if (!configured) return resolveApiBase();
  return configured.replace(/\/+$/, "");
}

async function deployControlApiRequest<T>(path: string, options: AdminRequestOptions = {}): Promise<T> {
  const deployBase = resolveDeployControlBase();
  const defaultBase = resolveApiBase();
  const allowNetworkFallback = options.allowNetworkFallback ?? true;
  if (deployBase === defaultBase) {
    return apiRequest<T>(path, options);
  }

  try {
    return await requestWithBase<T>(deployBase, path, options);
  } catch (error) {
    if (error instanceof TypeError) {
      if (!allowNetworkFallback) {
        throw new APIError(
          `Deployment-control API is unreachable at ${deployBase}. Start the deployment-control profile and retry.`,
          503,
          { code: "deployment_control_unreachable", base_url: deployBase },
        );
      }
      return apiRequest<T>(path, options);
    }
    throw error;
  }
}

async function requestWithBase<T>(baseUrl: string, path: string, options: AdminRequestOptions): Promise<T> {
  const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
  const token = options.auth === false ? null : getAccessToken();
  const headers = new Headers(options.headers ?? {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  const response = await fetch(url, {
    ...options,
    credentials: "include",
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const body = await readBody(response);
  if (!response.ok) {
    const detail = extractDetail(body) || `${response.status} ${response.statusText}`;
    throw new APIError(detail, response.status, body);
  }
  return body as T;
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

function extractDetail(body: unknown) {
  if (typeof body === "string") return body;
  if (body && typeof body === "object" && "detail" in body && typeof body.detail === "string") {
    return body.detail;
  }
  return "";
}

function toKnowledgeGraphDomain(domain: AdminDomain): KnowledgeGraphDomain {
  return {
    id: domain.id,
    display_name: domain.display_name || domain.id,
    domain_id: domain.id,
    workspace: domain.display_name || domain.id,
    port: domain.host_port,
    service: domain.id,
    base_url: "",
    status: domain.status,
    is_healthy: domain.is_healthy,
    is_default: domain.is_default,
    host_port: domain.host_port,
    embedding: domain.embedding
      ? {
          profile_id: domain.embedding.profile_id,
          model: domain.embedding.model,
          dimensions: domain.embedding.dimensions ?? null,
        }
      : null,
  };
}

function toKnowledgeGraphDomainFromFirstClass(domain: FirstClassAdminDomain): KnowledgeGraphDomain {
  const metadata = domain.metadata ?? {};
  const hostPort =
    typeof domain.host_port === "number"
      ? domain.host_port
      : typeof metadata.host_port === "number"
      ? metadata.host_port
      : typeof metadata.host_port === "string"
        ? Number.parseInt(metadata.host_port, 10)
        : undefined;
  const status = domain.status ?? domain.manifest_status ?? (domain.state === "failed" ? "error" : domain.state);
  const isHealthy =
    typeof domain.is_healthy === "boolean"
      ? domain.is_healthy
      : domain.health_status === "healthy"
        ? true
        : domain.health_status === "unhealthy"
          ? false
          : undefined;
  const embedding = resolveEmbeddingSnapshot(domain);
  return {
    id: domain.id,
    display_name: domain.display_name || domain.id,
    domain_id: domain.id,
    workspace: domain.display_name || domain.id,
    port: hostPort ?? 0,
    service: domain.id,
    base_url: "",
    status,
    is_healthy: isHealthy,
    is_default: domain.is_default ?? false,
    available: domain.available,
    unavailable_reason: domain.unavailable_reason,
    registry_available: domain.registry_available,
    lifecycle_state: domain.lifecycle_state !== undefined ? domain.lifecycle_state : domain.state,
    manifest_status: domain.manifest_status,
    management_state: domain.management_state,
    lifecycle: domain.lifecycle,
    health: domain.health,
    reachability_reason: domain.reachability_reason,
    provider_artifact_stale: domain.provider_artifact_stale,
    sources: domain.sources,
    reachability: domain.reachability,
    artifact_diagnostics: domain.artifact_diagnostics ?? null,
    host_port: hostPort,
    embedding,
  };
}

function resolveEmbeddingSnapshot(
  domain: FirstClassAdminDomain,
): { profile_id: string; model: string; dimensions?: number | null } | null {
  if (domain.embedding?.profile_id && domain.embedding.model) {
    return {
      profile_id: domain.embedding.profile_id,
      model: domain.embedding.model,
      dimensions: domain.embedding.dimensions ?? null,
    };
  }

  const metadata = domain.metadata;
  if (!metadata || typeof metadata !== "object") return null;
  const desiredManifest = metadata.desired_manifest;
  if (!desiredManifest || typeof desiredManifest !== "object") return null;
  const embedding = desiredManifest.embedding;
  if (!embedding || typeof embedding !== "object") return null;

  const profileId = typeof embedding.profile_id === "string" ? embedding.profile_id : "";
  const model = typeof embedding.model === "string" ? embedding.model : "";
  const dimensions = typeof embedding.dimensions === "number" ? embedding.dimensions : null;
  if (!profileId || !model) return null;
  return { profile_id: profileId, model, dimensions };
}

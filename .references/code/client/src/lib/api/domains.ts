import { apiRequest } from "@/lib/api/client";
import type { LightRagDomain } from "@/types/chat";

type UserDomainPayload = {
  id: string;
  display_name: string;
  host_port: number;
  status?: string;
  is_healthy?: boolean;
  is_default?: boolean;
  available?: boolean;
  unavailable_reason?: string | null;
  registry_available?: boolean;
  lifecycle_state?: string | null;
  manifest_status?: string | null;
  management_state?: string;
  sources?: string[];
  reachability?: LightRagDomain["reachability"];
};

export async function fetchLightRagDomains(): Promise<LightRagDomain[]> {
  const payload = await apiRequest<{ domains: UserDomainPayload[] }>("/lightrag/domains");
  return payload.domains.map(toLightRagDomain);
}

function toLightRagDomain(domain: UserDomainPayload): LightRagDomain {
  return {
    domain_id: domain.id,
    workspace: domain.display_name || domain.id,
    port: domain.host_port,
    service: domain.id,
    base_url: "",
    status: domain.status,
    is_healthy: domain.is_healthy,
    is_default: domain.is_default,
    available: domain.available,
    unavailable_reason: domain.unavailable_reason,
    registry_available: domain.registry_available,
    lifecycle_state: domain.lifecycle_state,
    manifest_status: domain.manifest_status,
    management_state: domain.management_state,
    sources: domain.sources,
    reachability: domain.reachability,
  };
}

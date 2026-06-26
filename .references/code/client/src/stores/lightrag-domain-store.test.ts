import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LightRagDomain } from "@/types/chat";

const domains = {
  fatigue: {
    domain_id: "fatigue",
    workspace: "Fatigue",
    port: 9622,
    service: "fatigue",
    base_url: "",
    status: "running",
    is_healthy: true,
    available: true,
  },
  manuals: {
    domain_id: "manuals",
    workspace: "Manuals",
    port: 9623,
    service: "manuals",
    base_url: "",
    status: "running",
    is_healthy: true,
    available: true,
  },
  stopped: {
    domain_id: "stopped",
    workspace: "Stopped",
    port: 9624,
    service: "stopped",
    base_url: "",
    status: "stopped",
    is_healthy: true,
    available: false,
  },
  unhealthy: {
    domain_id: "unhealthy",
    workspace: "Unhealthy",
    port: 9625,
    service: "unhealthy",
    base_url: "",
    status: "running",
    is_healthy: false,
    available: false,
  },
  unavailableRunningHealthy: {
    domain_id: "unavailable-running-healthy",
    workspace: "Unavailable Running Healthy",
    port: 9626,
    service: "unavailable-running-healthy",
    base_url: "",
    status: "running",
    is_healthy: true,
    available: false,
  },
  reachableStatusUnknown: {
    domain_id: "reachable-status-unknown",
    workspace: "Reachable Status Unknown",
    port: 9627,
    service: "reachable-status-unknown",
    base_url: "",
    status: "running",
    is_healthy: false,
    available: true,
    reachability: {
      ok: false,
      reason_code: "connection_refused",
    },
  },
} satisfies Record<string, LightRagDomain>;

describe("LightRAG domain store", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("loads only backend-available domains and keeps a valid persisted selection", async () => {
    const { storage, store } = await loadStore([
      domains.fatigue,
      domains.manuals,
      domains.stopped,
      domains.unhealthy,
      domains.unavailableRunningHealthy,
    ]);
    storage.set("context_engine_selected_lightrag_domain_id", "manuals");

    await store.getLightRagDomainState().loadDomains();
    const state = store.getLightRagDomainState();

    expect(state.domains.map((domain) => domain.domain_id)).toEqual(["fatigue", "manuals"]);
    expect(state.selectedDomainId).toBe("manuals");
    expect(state.selectedDomain?.domain_id).toBe("manuals");
    expect(storage.get("context_engine_selected_lightrag_domain_id")).toBe("manuals");
  });

  it("falls back to the first running healthy domain when persisted selection is unavailable", async () => {
    const { storage, store } = await loadStore([domains.fatigue, domains.manuals]);
    storage.set("context_engine_selected_lightrag_domain_id", "missing");

    await store.getLightRagDomainState().loadDomains();
    const state = store.getLightRagDomainState();

    expect(state.selectedDomainId).toBe("fatigue");
    expect(state.selectedDomain?.domain_id).toBe("fatigue");
    expect(storage.get("context_engine_selected_lightrag_domain_id")).toBe("fatigue");
  });

  it("keeps backend-available domains visible even when live reachability failed", async () => {
    const { store } = await loadStore([domains.reachableStatusUnknown]);

    await store.getLightRagDomainState().loadDomains();
    const state = store.getLightRagDomainState();

    expect(state.domains.map((domain) => domain.domain_id)).toEqual(["reachable-status-unknown"]);
    expect(state.selectedDomain?.reachability?.reason_code).toBe("connection_refused");
  });
});

async function loadStore(loadedDomains: LightRagDomain[]) {
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: vi.fn((key: string) => storage.get(key) ?? null),
        setItem: vi.fn((key: string, value: string) => storage.set(key, value)),
        removeItem: vi.fn((key: string) => storage.delete(key)),
      },
    },
  });
  vi.doMock("@/lib/api/domains", () => ({
    fetchLightRagDomains: vi.fn(async () => loadedDomains),
  }));
  const store = await import("@/stores/lightrag-domain-store");
  return { storage, store };
}

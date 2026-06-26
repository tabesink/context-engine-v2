"use client";

import { useSyncExternalStore } from "react";
import { fetchLightRagDomains } from "@/lib/api/domains";
import type { LightRagDomain } from "@/types/chat";

const SELECTED_DOMAIN_STORAGE_KEY = "context_engine_selected_lightrag_domain_id";

type LightRagDomainState = {
  domains: LightRagDomain[];
  selectedDomainId: string | null;
  status: "idle" | "loading" | "ready" | "error";
  error?: string;
  loadDomains: () => Promise<void>;
  setSelectedDomainId: (domainId: string | null) => void;
  selectedDomain: LightRagDomain | undefined;
};

const listeners = new Set<() => void>();

let state: LightRagDomainState = {
  domains: [],
  selectedDomainId: readSelectedDomainId(),
  status: "idle",
  loadDomains,
  setSelectedDomainId,
  selectedDomain: undefined,
};

function setState(patch: Partial<LightRagDomainState>) {
  state = deriveState({ ...state, ...patch });
  listeners.forEach((listener) => listener());
}

function deriveState(next: LightRagDomainState): LightRagDomainState {
  const selectedById = next.selectedDomainId
    ? next.domains.find((domain) => domain.domain_id === next.selectedDomainId)
    : undefined;
  const selectedDomain = selectedById;
  return {
    ...next,
    selectedDomain,
    selectedDomainId: selectedDomain?.domain_id ?? next.selectedDomainId,
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return state;
}

async function loadDomains() {
  if (state.status === "loading") return;
  setState({ status: "loading", error: undefined });

  try {
    const domains = (await fetchLightRagDomains()).filter(isRunningHealthyDomain);
    const preferredDomainId = state.selectedDomainId ?? readSelectedDomainId();
    const selectedDomain =
      domains.find((domain) => domain.domain_id === preferredDomainId) ??
      domains[0];
    persistSelectedDomainId(selectedDomain?.domain_id ?? null);
    setState({
      domains,
      selectedDomainId: selectedDomain?.domain_id ?? null,
      status: "ready",
    });
  } catch (error) {
    setState({
      status: "error",
      error: error instanceof Error ? error.message : "Could not load Knowledge Graph domains.",
    });
  }
}

function setSelectedDomainId(domainId: string | null) {
  persistSelectedDomainId(domainId);
  setState({
    selectedDomainId: domainId,
  });
}

export function useLightRagDomainStore<T = LightRagDomainState>(
  selector: (state: LightRagDomainState) => T = (value) => value as T,
): T {
  return useSyncExternalStore(subscribe, () => selector(getSnapshot()), () => selector(getSnapshot()));
}

export function getLightRagDomainState() {
  return getSnapshot();
}

export function getSelectedLightRagDomainId() {
  return state.selectedDomain?.domain_id ?? state.selectedDomainId ?? readSelectedDomainId();
}

function isRunningHealthyDomain(domain: LightRagDomain) {
  return domain.available === true;
}

function readSelectedDomainId() {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(SELECTED_DOMAIN_STORAGE_KEY);
}

function persistSelectedDomainId(domainId: string | null) {
  if (typeof window === "undefined") return;
  if (domainId) {
    window.localStorage.setItem(SELECTED_DOMAIN_STORAGE_KEY, domainId);
    return;
  }
  window.localStorage.removeItem(SELECTED_DOMAIN_STORAGE_KEY);
}

export { SELECTED_DOMAIN_STORAGE_KEY };

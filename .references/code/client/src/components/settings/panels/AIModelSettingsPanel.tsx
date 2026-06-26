"use client";

import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import Image from "next/image";
import { toast } from "sonner";
import { SettingsRouteHeader, SettingsSectionTitle } from "@/components/settings/settings-panel-structure";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  settingsProviderDetailClassName,
  settingsProviderLayoutClassName,
  settingsProviderListClassName,
} from "@/components/settings/settings-controls";
import { aiSettingsApi } from "@/lib/api/ai-settings";
import { fetchChatSynthesisCapability } from "@/lib/api/chat-query";
import { knowledgeGraphAdminApi, type KnowledgeGraphDomain } from "@/lib/api/knowledge-graph-admin";
import { cn, errorMessage as getErrorMessage } from "@/lib/utils";
import { selectIsAdmin, useAuthStore } from "@/stores/auth-store";
import type { AISettingsResponse, AIModelProfile, AISynthesisProfile, ProviderKind } from "@/types/ai-settings";

const statusClassName = "inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700";
const keyStatusClassName = "mt-1 text-[11px] text-neutral-600";
const hiddenKeyMaskPlaceholder = "****************";
const inputClassName =
  "h-8 rounded-none border-0 border-b border-neutral-300 bg-neutral-50 px-2 text-sm text-neutral-900 shadow-none placeholder:text-neutral-400 focus-visible:border-neutral-500 focus-visible:ring-0";

const providerCatalog: Array<{
  id: ProviderKind;
  label: string;
  secretName?: string;
  deployment: "cloud" | "local";
}> = [
  { id: "openai", label: "OpenAI", secretName: "OPENAI_API_KEY", deployment: "cloud" },
  { id: "bedrock_openai", label: "AWS Bedrock", secretName: "AWS_BEARER_TOKEN_BEDROCK", deployment: "cloud" },
  { id: "ollama", label: "Ollama", deployment: "local" },
];

function providerReadinessLabel(requiresSecret: boolean, secretStatus: "present" | "missing"): string {
  if (!requiresSecret || secretStatus === "present") return "Ready";
  return "Missing key";
}

function providerReadinessDotClass(requiresSecret: boolean, secretStatus: "present" | "missing"): string {
  if (!requiresSecret || secretStatus === "present") return "bg-emerald-500";
  return "bg-red-500";
}

function providerDeploymentLabel(deployment: "cloud" | "local"): string {
  return deployment === "local" ? "Local" : "Cloud";
}

function providerDeploymentDotClass(deployment: "cloud" | "local"): string {
  return deployment === "local" ? "bg-emerald-500" : "bg-sky-500";
}

type ProviderKeyStatus = "accepted" | "missing" | "invalid";
type RuntimeSyncState = {
  synthesisAvailable: boolean | null;
  staleDomainIds: string[];
  loading: boolean;
  applying: boolean;
  error: string | null;
};

function providerKeyStatusLabel(status: ProviderKeyStatus): string {
  if (status === "accepted") return "Accepted Key";
  if (status === "invalid") return "Invalid Key";
  return "Missing Key";
}

function ProviderLogo({ provider, size = 40 }: { provider: ProviderKind; size?: number }) {
  // Preserve app's existing provider branding assets during settings polish.
  if (provider === "bedrock_openai") {
    return (
      <Image
        src="/aws_logo_transparent.png"
        alt="AWS logo"
        width={size}
        height={size}
        unoptimized
        className="object-contain"
        style={{ height: size, width: size }}
      />
    );
  }

  if (provider === "ollama") {
    return (
      <Image
        src="/ollama_logo_transparent.png"
        alt="Ollama logo"
        width={size}
        height={size}
        unoptimized
        className="object-contain"
        style={{ height: size, width: size }}
      />
    );
  }

  return (
    <Image
      src="/openai_logo.svg"
      alt="OpenAI logo"
      width={size}
      height={size}
      unoptimized
      className="object-contain"
      style={{ height: size, width: size }}
    />
  );
}

function isProviderConfigStale(domain: KnowledgeGraphDomain): boolean {
  return Boolean(
    domain.provider_artifact_stale ||
      domain.artifact_diagnostics?.issues?.some((issue) => issue.startsWith("provider_")),
  );
}

function staleDomainLabel(count: number): string {
  if (count === 1) return "1 stale domain";
  return `${count} stale domains`;
}

function RuntimeSyncSection({
  state,
  onRefresh,
  onApplyStaleDomains,
}: {
  state: RuntimeSyncState;
  onRefresh: () => void;
  onApplyStaleDomains: () => void;
}) {
  const synthesisLabel =
    state.synthesisAvailable === null
      ? "Chat synthesis unknown"
      : state.synthesisAvailable
        ? "Chat synthesis ready"
        : "Chat synthesis setup required";
  const staleCount = state.staleDomainIds.length;

  return (
    <section className="rounded-md border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SettingsSectionTitle
          title="Runtime sync"
          description="Refresh the live chat and LightRAG Domain runtime wiring after provider key changes."
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={state.loading || state.applying}
          onClick={onRefresh}
          className="h-8 rounded-md border-neutral-200 bg-white px-3 text-xs shadow-none"
        >
          {state.loading ? "Refreshing..." : "Refresh status"}
        </Button>
      </div>

      <div className="mt-3 grid gap-2 text-xs text-neutral-700 sm:grid-cols-2">
        <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3">
          <p className="font-medium text-neutral-900">{synthesisLabel}</p>
          <p className="mt-1 text-[11px] leading-4 text-neutral-600">
            Active answer synthesis profile used by Chat.
          </p>
        </div>
        <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3">
          <p className="font-medium text-neutral-900">{staleDomainLabel(staleCount)}</p>
          <p className="mt-1 text-[11px] leading-4 text-neutral-600">
            Domains that need provider config re-applied.
          </p>
        </div>
      </div>

      {state.error ? <p className="mt-2 text-xs text-destructive">{state.error}</p> : null}

      <div className="mt-3 flex justify-end">
        <Button
          type="button"
          size="sm"
          disabled={state.loading || state.applying || staleCount === 0}
          onClick={onApplyStaleDomains}
          className="h-8 rounded-md border border-neutral-950 bg-neutral-950 px-3 text-xs text-white shadow-none hover:bg-neutral-800"
        >
          {state.applying ? "Applying..." : "Apply config to stale domains"}
        </Button>
      </div>
    </section>
  );
}

function ProviderListItem({
  label,
  requiresSecret,
  secretStatus,
  selected,
  provider,
  onSelect,
  onMoveNext,
  onMovePrevious,
}: {
  provider: ProviderKind;
  label: string;
  requiresSecret: boolean;
  secretStatus: "present" | "missing";
  selected: boolean;
  onSelect: () => void;
  onMoveNext: () => void;
  onMovePrevious: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowRight") {
          event.preventDefault();
          onMoveNext();
        }
        if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
          event.preventDefault();
          onMovePrevious();
        }
      }}
      tabIndex={selected ? 0 : -1}
      className={cn(
        "relative flex w-full items-center gap-3 border-b border-neutral-100 px-4 py-3 text-left transition-colors last:border-b-0",
        selected ? "bg-blue-50/70" : "bg-transparent hover:bg-neutral-50/80",
      )}
    >
      {selected ? (
        <span className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r bg-blue-600" aria-hidden />
      ) : null}
      <div className="grid h-9 w-9 shrink-0 place-items-center">
        <ProviderLogo provider={provider} size={36} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-neutral-900">{label}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-neutral-600">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${providerReadinessDotClass(requiresSecret, secretStatus)}`}
            aria-hidden
          />
          <span className="truncate">{providerReadinessLabel(requiresSecret, secretStatus)}</span>
        </p>
      </div>
    </button>
  );
}

function ProviderDetailPane({
  provider,
  label,
  deployment,
  secretName,
  profiles,
  secretInput,
  secretBusy,
  secretTestBusy,
  secretVisible,
  providerKeyStatus,
  onSecretInputChange,
  onToggleSecretVisible,
  onSaveSecret,
  onTestSecret,
}: {
  provider: ProviderKind;
  label: string;
  deployment: "cloud" | "local";
  secretName?: string;
  profiles: AIModelProfile[];
  secretInput: string;
  secretBusy: boolean;
  secretTestBusy: boolean;
  secretVisible: boolean;
  providerKeyStatus: ProviderKeyStatus;
  onSecretInputChange: (value: string) => void;
  onToggleSecretVisible: () => void;
  onSaveSecret: () => void;
  onTestSecret: () => void;
}) {
  const providerProfiles = profiles.filter((item) => item.provider === provider);
  const languageModelProfiles = providerProfiles.filter((item) => item.kind === "llm");
  const embeddingProfiles = providerProfiles.filter((item) => item.kind === "embedding");
  const canSave = secretInput.trim().length > 0 && !secretBusy;
  const canTest = !secretBusy && !secretTestBusy && (secretInput.trim().length > 0 || providerKeyStatus === "accepted");
  const showMaskedAcceptedPlaceholder = providerKeyStatus === "accepted" && !secretVisible && secretInput.trim().length === 0;

  const renderProfileRows = (items: AIModelProfile[]) => {
    if (items.length === 0) {
      return <p className="px-3 py-2.5 text-[11px] text-neutral-500">No models in this section.</p>;
    }

    return items.map((profile, index) => {
      const isLast = index === items.length - 1;
      return (
        <div
          key={profile.id}
          className={cn(
            "flex items-center justify-between gap-3 px-3 py-2.5",
            !isLast && "border-b border-neutral-100",
          )}
        >
          <div className="min-w-0 pl-4">
            <span className={cn("block truncate text-[13px]", profile.is_enabled ? "text-neutral-900" : "text-neutral-500")}>
              {profile.model}
            </span>
          </div>
          <span className="text-[11px] text-neutral-500">{profile.is_enabled ? "Enabled" : "Disabled"}</span>
        </div>
      );
    });
  };

  return (
    <div className={settingsProviderDetailClassName}>
      <div className="flex items-start gap-3 border-b border-neutral-100 pb-4">
        <div className="flex min-w-0 items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center">
            <ProviderLogo provider={provider} />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] font-medium leading-5 text-neutral-950">{label}</h3>
            <p className={`${statusClassName} mt-1.5`}>
              <span
                className={`h-1.5 w-1.5 rounded-full ${providerDeploymentDotClass(deployment)}`}
                aria-hidden
              />
              {providerDeploymentLabel(deployment)}
            </p>
          </div>
        </div>
      </div>

      {secretName ? (
        <div className="border-b border-neutral-100 py-4">
          <div className="flex max-w-xl items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="relative">
                <Input
                  id={`provider-secret-${secretName}`}
                  type={secretVisible ? "text" : "password"}
                  value={secretInput}
                  onChange={(event) => onSecretInputChange(event.target.value)}
                  placeholder={showMaskedAcceptedPlaceholder ? hiddenKeyMaskPlaceholder : "Enter API Key..."}
                  aria-label="Credential"
                  className={`${inputClassName} pr-9`}
                  autoComplete="off"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={onToggleSecretVisible}
                  className="absolute right-0 top-0 h-8 w-8 rounded-md border border-transparent text-neutral-500 hover:border-neutral-200 hover:bg-neutral-50 hover:text-neutral-800"
                  aria-label={secretVisible ? `Hide ${label} credential` : `Show ${label} credential`}
                >
                  {secretVisible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </Button>
              </div>
              <p className={keyStatusClassName}>{providerKeyStatusLabel(providerKeyStatus)}</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onTestSecret}
              disabled={!canTest}
              className="h-8 shrink-0 rounded-md border-neutral-200 bg-white px-3 text-neutral-900 shadow-none hover:bg-neutral-50"
            >
              {secretTestBusy ? "Testing..." : "Test API Key"}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={onSaveSecret}
              disabled={!canSave}
              className="h-8 shrink-0 rounded-md border border-neutral-950 bg-neutral-950 px-3 text-white shadow-none hover:bg-neutral-800"
            >
              {secretBusy ? "Saving..." : "Save"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-1 border-b border-neutral-100 py-4">
          <SettingsSectionTitle
            title="Local runtime"
            description="Ollama runs locally and does not require a write-only API credential in this panel."
          />
        </div>
      )}

      <div className="space-y-3 pt-4">
        {providerProfiles.length > 0 ? (
          <div className="overflow-hidden bg-white">
            <details open className="group border-b border-neutral-100">
              <summary className="cursor-pointer list-none px-3 py-2 text-[13px] font-medium leading-5 text-neutral-900 marker:hidden [&::-webkit-details-marker]:hidden">
                Language Models
              </summary>
              <div>{renderProfileRows(languageModelProfiles)}</div>
            </details>
            <details open className="group">
              <summary className="cursor-pointer list-none px-3 py-2 text-[13px] font-medium leading-5 text-neutral-900 marker:hidden [&::-webkit-details-marker]:hidden">
                Embedding Models
              </summary>
              <div>{renderProfileRows(embeddingProfiles)}</div>
            </details>
          </div>
        ) : (
          <p className="text-[11px] text-neutral-500">No profiles for this provider.</p>
        )}
      </div>
    </div>
  );
}

function ChatSynthesisSection({
  profiles,
  synthesisProfiles,
  activeProfileId,
  busyState,
  onCreateCandidate,
  onValidateCandidate,
  onActivateCandidate,
}: {
  profiles: AIModelProfile[];
  synthesisProfiles: AISynthesisProfile[];
  activeProfileId: string | null;
  busyState: { creating: boolean; validatingId: string | null; activatingId: string | null };
  onCreateCandidate: (sourceProfileId: string) => void;
  onValidateCandidate: (synthesisProfileId: string) => void;
  onActivateCandidate: (synthesisProfileId: string) => void;
}) {
  const llmProfiles = profiles.filter((profile) => profile.kind === "llm" && profile.is_enabled);
  const activeProfile = synthesisProfiles.find((profile) => profile.id === activeProfileId) ?? null;

  return (
    <section className="rounded-md border border-neutral-200 bg-white p-4">
      <SettingsSectionTitle
        title="Chat synthesis"
        description="Deployment-wide answer generation. Create a candidate, validate it, then activate it for all users."
      />
      <div className="mt-3 space-y-3">
        <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700">
          <p className="font-medium text-neutral-900">Active profile</p>
          <p className="mt-1">
            {activeProfile
              ? `${activeProfile.source_profile_display_name} · ${activeProfile.model}`
              : "No active synthesis profile yet."}
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-neutral-900">Create candidate from enabled language model</p>
          <div className="flex flex-wrap gap-2">
            {llmProfiles.map((profile) => (
              <Button
                key={profile.id}
                type="button"
                size="sm"
                variant="outline"
                disabled={busyState.creating}
                onClick={() => onCreateCandidate(profile.id)}
                className="h-8 rounded-md border-neutral-200 bg-white text-xs text-neutral-800 shadow-none hover:bg-neutral-50"
              >
                {busyState.creating ? "Creating..." : `Candidate: ${profile.display_name}`}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-neutral-900">Candidates</p>
          {synthesisProfiles.length === 0 ? (
            <p className="text-xs text-neutral-600">No candidates created yet.</p>
          ) : (
            <div className="space-y-2">
              {synthesisProfiles.map((candidate) => (
                <div key={candidate.id} className="rounded-md border border-neutral-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-neutral-900">
                      {candidate.source_profile_display_name} · {candidate.model} · rev {candidate.revision_number}
                    </p>
                    {candidate.is_active ? (
                      <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                        Active
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[11px] text-neutral-600">
                    Validation: {candidate.validation_status ?? "pending"}
                    {candidate.validation_message ? ` · ${candidate.validation_message}` : ""}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyState.validatingId === candidate.id || busyState.activatingId === candidate.id}
                      onClick={() => onValidateCandidate(candidate.id)}
                      className="h-7 rounded-md border-neutral-200 bg-white px-2 text-[11px] shadow-none"
                    >
                      {busyState.validatingId === candidate.id ? "Validating..." : "Validate"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        candidate.validation_status !== "validated" ||
                        busyState.activatingId === candidate.id ||
                        candidate.is_active
                      }
                      onClick={() => onActivateCandidate(candidate.id)}
                      className="h-7 rounded-md border border-neutral-950 bg-neutral-950 px-2 text-[11px] text-white shadow-none hover:bg-neutral-800"
                    >
                      {busyState.activatingId === candidate.id ? "Activating..." : "Activate"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function AIModelSettingsPanel() {
  const isAdmin = useAuthStore(selectIsAdmin);
  const [settings, setSettings] = React.useState<AISettingsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [secretInputs, setSecretInputs] = React.useState<Record<string, string>>({});
  const [secretBusyByName, setSecretBusyByName] = React.useState<Record<string, boolean>>({});
  const [secretTestBusyByName, setSecretTestBusyByName] = React.useState<Record<string, boolean>>({});
  const [secretVisibleByName, setSecretVisibleByName] = React.useState<Record<string, boolean>>({});
  const [invalidSecretByName, setInvalidSecretByName] = React.useState<Record<string, boolean>>({});
  const [selectedProvider, setSelectedProvider] = React.useState<ProviderKind>("openai");
  const [creatingCandidate, setCreatingCandidate] = React.useState(false);
  const [validatingCandidateId, setValidatingCandidateId] = React.useState<string | null>(null);
  const [activatingCandidateId, setActivatingCandidateId] = React.useState<string | null>(null);
  const [runtimeSync, setRuntimeSync] = React.useState<RuntimeSyncState>({
    synthesisAvailable: null,
    staleDomainIds: [],
    loading: true,
    applying: false,
    error: null,
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const nextSettings = await aiSettingsApi.get();
      setSettings(nextSettings);
    } catch (nextError) {
      toast.error(getErrorMessage(nextError, "Failed to load AI settings"));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshRuntimeSync = React.useCallback(async () => {
    setRuntimeSync((current) => ({ ...current, loading: true, error: null }));
    try {
      const [capability, domains] = await Promise.all([
        fetchChatSynthesisCapability(),
        knowledgeGraphAdminApi.list(),
      ]);
      setRuntimeSync((current) => ({
        ...current,
        synthesisAvailable: capability.synthesis_available,
        staleDomainIds: domains.filter(isProviderConfigStale).map((domain) => domain.id),
        loading: false,
      }));
    } catch (nextError) {
      setRuntimeSync((current) => ({
        ...current,
        loading: false,
        error: getErrorMessage(nextError, "Runtime sync status is unavailable"),
      }));
    }
  }, []);

  React.useEffect(() => {
    if (!isAdmin) return;
    const task = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(task);
  }, [isAdmin, load]);

  React.useEffect(() => {
    if (!isAdmin) return;
    const task = window.setTimeout(() => {
      void refreshRuntimeSync();
    }, 0);
    return () => window.clearTimeout(task);
  }, [isAdmin, refreshRuntimeSync]);

  const setSecretInput = (secretName: string, value: string) => {
    setSecretInputs((current) => ({ ...current, [secretName]: value }));
    setInvalidSecretByName((current) => ({ ...current, [secretName]: false }));
  };

  const toggleSecretVisible = (secretName: string) => {
    setSecretVisibleByName((current) => ({ ...current, [secretName]: !current[secretName] }));
  };

  const onSaveSecret = async (secretName: string) => {
    const value = (secretInputs[secretName] || "").trim();
    if (!value) return;
    setSecretBusyByName((current) => ({ ...current, [secretName]: true }));
    try {
      const next = await aiSettingsApi.setProviderSecret(secretName, { value });
      setSettings(next);
      setInvalidSecretByName((current) => ({ ...current, [secretName]: false }));
      // Keep the accepted secret in-memory for this session so it can be revealed via the eye toggle.
      setSecretInput(secretName, value);
      void refreshRuntimeSync();
      toast.success(`${secretName} saved. Existing LightRAG Domains need Apply config to use it.`);
    } catch (nextError) {
      setInvalidSecretByName((current) => ({ ...current, [secretName]: true }));
      toast.error(getErrorMessage(nextError, `Failed to save ${secretName}`));
    } finally {
      setSecretBusyByName((current) => ({ ...current, [secretName]: false }));
    }
  };

  const onTestSecret = async (secretName: string) => {
    const value = (secretInputs[secretName] || "").trim();
    const payload = value ? { value } : undefined;
    setSecretTestBusyByName((current) => ({ ...current, [secretName]: true }));
    try {
      const result = await aiSettingsApi.testProviderSecret(secretName, payload);
      if (result.success) {
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }
    } catch (nextError) {
      toast.error(getErrorMessage(nextError, `Failed to test ${secretName}`));
    } finally {
      setSecretTestBusyByName((current) => ({ ...current, [secretName]: false }));
    }
  };

  if (!isAdmin) {
    return (
      <div className="px-5 py-4">
        <p className="text-[13px] font-medium text-neutral-900">Admin access required</p>
        <p className="mt-0.5 text-[11px] leading-4 text-neutral-600">
          Sign in with an admin account to configure model providers.
        </p>
      </div>
    );
  }

  const profiles = settings?.profiles ?? [];
  const selectedProviderItem = providerCatalog.find((item) => item.id === selectedProvider) ?? providerCatalog[0];
  const openAiSecretStatus = settings?.secret_status.OPENAI_API_KEY ?? "missing";
  const bedrockSecretStatus = settings?.secret_status.AWS_BEARER_TOKEN_BEDROCK ?? "missing";

  const secretStatusByProvider: Record<ProviderKind, "present" | "missing"> = {
    openai: openAiSecretStatus,
    bedrock_openai: bedrockSecretStatus,
    ollama: "present",
  };

  const selectedSecretName = selectedProviderItem.secretName;
  const selectedProviderKeyStatus: ProviderKeyStatus = selectedSecretName
    ? invalidSecretByName[selectedSecretName]
      ? "invalid"
      : settings?.secret_status[selectedSecretName] === "present"
        ? "accepted"
        : "missing"
    : "accepted";
  const selectedProviderIndex = providerCatalog.findIndex((item) => item.id === selectedProvider);

  const moveProviderSelection = (direction: 1 | -1) => {
    const maxIndex = providerCatalog.length - 1;
    const currentIndex = selectedProviderIndex < 0 ? 0 : selectedProviderIndex;
    const nextIndex = currentIndex + direction;
    const clampedIndex = nextIndex < 0 ? maxIndex : nextIndex > maxIndex ? 0 : nextIndex;
    setSelectedProvider(providerCatalog[clampedIndex].id);
  };

  const onCreateCandidate = async (sourceProfileId: string) => {
    setCreatingCandidate(true);
    try {
      await aiSettingsApi.createSynthesisCandidate({ source_profile_id: sourceProfileId });
      await load();
      toast.success("Candidate synthesis profile created.");
    } catch (nextError) {
      toast.error(getErrorMessage(nextError, "Failed to create synthesis candidate"));
    } finally {
      setCreatingCandidate(false);
    }
  };

  const onValidateCandidate = async (synthesisProfileId: string) => {
    setValidatingCandidateId(synthesisProfileId);
    try {
      const result = await aiSettingsApi.validateSynthesisCandidate(synthesisProfileId);
      await load();
      if (result.success) {
        toast.success("Candidate validated.");
      } else {
        toast.error(result.message);
      }
    } catch (nextError) {
      toast.error(getErrorMessage(nextError, "Failed to validate candidate"));
    } finally {
      setValidatingCandidateId(null);
    }
  };

  const onActivateCandidate = async (synthesisProfileId: string) => {
    setActivatingCandidateId(synthesisProfileId);
    try {
      const next = await aiSettingsApi.activateSynthesisProfile({ synthesis_profile_id: synthesisProfileId });
      setSettings(next);
      void refreshRuntimeSync();
      toast.success("Chat synthesis profile activated.");
    } catch (nextError) {
      toast.error(getErrorMessage(nextError, "Failed to activate candidate"));
    } finally {
      setActivatingCandidateId(null);
    }
  };

  const onApplyStaleDomains = async () => {
    const staleDomainIds = runtimeSync.staleDomainIds;
    if (staleDomainIds.length === 0) return;
    setRuntimeSync((current) => ({ ...current, applying: true, error: null }));
    let applied = 0;
    try {
      for (const domainId of staleDomainIds) {
        await knowledgeGraphAdminApi.applyProviderConfig(domainId);
        applied += 1;
      }
      await refreshRuntimeSync();
      toast.success(
        applied === 1
          ? "Applied provider config to 1 stale domain."
          : `Applied provider config to ${applied} stale domains.`,
      );
    } catch (nextError) {
      toast.error(getErrorMessage(nextError, "Failed to apply provider config to stale domains"));
      void refreshRuntimeSync();
    } finally {
      setRuntimeSync((current) => ({ ...current, applying: false }));
    }
  };

  return (
    <div className="space-y-4">
      <SettingsRouteHeader title="Model Provider" />
      <section className="rounded-md border border-neutral-200 bg-white p-4">
        <SettingsSectionTitle
          title="Provider credentials"
          description="Manage provider keys and profile inventory. Credentials are write-only and never returned."
        />

        <div className={`${settingsProviderLayoutClassName} mt-3`}>
          <div className={settingsProviderListClassName}>
            <div
              role="radiogroup"
              aria-label="Model providers"
              className="min-h-0 max-h-[260px] flex-1 overflow-y-auto lg:max-h-none"
            >
              {providerCatalog.map((item) => (
                <ProviderListItem
                  key={item.id}
                  provider={item.id}
                  label={item.label}
                  requiresSecret={Boolean(item.secretName)}
                  secretStatus={secretStatusByProvider[item.id]}
                  selected={selectedProvider === item.id}
                  onSelect={() => setSelectedProvider(item.id)}
                  onMoveNext={() => moveProviderSelection(1)}
                  onMovePrevious={() => moveProviderSelection(-1)}
                />
              ))}
            </div>
          </div>

          <ProviderDetailPane
            provider={selectedProvider}
            label={selectedProviderItem.label}
            deployment={selectedProviderItem.deployment}
            secretName={selectedSecretName}
            profiles={profiles}
            secretInput={selectedSecretName ? secretInputs[selectedSecretName] || "" : ""}
            secretBusy={selectedSecretName ? Boolean(secretBusyByName[selectedSecretName]) : false}
            secretTestBusy={selectedSecretName ? Boolean(secretTestBusyByName[selectedSecretName]) : false}
            secretVisible={selectedSecretName ? Boolean(secretVisibleByName[selectedSecretName]) : false}
            providerKeyStatus={selectedProviderKeyStatus}
            onSecretInputChange={(value) => {
              if (selectedSecretName) setSecretInput(selectedSecretName, value);
            }}
            onToggleSecretVisible={() => {
              if (!selectedSecretName) return;
              const hasSessionSecret = Boolean((secretInputs[selectedSecretName] || "").trim());
              const isAccepted = selectedProviderKeyStatus === "accepted";
              const isCurrentlyHidden = !secretVisibleByName[selectedSecretName];
              if (isAccepted && isCurrentlyHidden && !hasSessionSecret) {
                toast.info("Stored key is hidden. Re-enter and save the key to reveal it in this session.");
                return;
              }
              toggleSecretVisible(selectedSecretName);
            }}
            onSaveSecret={() => {
              if (selectedSecretName) void onSaveSecret(selectedSecretName);
            }}
            onTestSecret={() => {
              if (selectedSecretName) void onTestSecret(selectedSecretName);
            }}
          />
        </div>
      </section>

      <ChatSynthesisSection
        profiles={profiles}
        synthesisProfiles={settings?.synthesis.profiles ?? []}
        activeProfileId={settings?.synthesis.active_profile_id ?? null}
        busyState={{
          creating: creatingCandidate,
          validatingId: validatingCandidateId,
          activatingId: activatingCandidateId,
        }}
        onCreateCandidate={onCreateCandidate}
        onValidateCandidate={onValidateCandidate}
        onActivateCandidate={onActivateCandidate}
      />

      <RuntimeSyncSection
        state={runtimeSync}
        onRefresh={() => void refreshRuntimeSync()}
        onApplyStaleDomains={() => void onApplyStaleDomains()}
      />

      <section className="rounded-md border border-neutral-200 bg-white p-4">
        <SettingsSectionTitle
          title="LightRAG domains"
          description="Embedding model ownership and runtime lifecycle stay in the Domains panel; chat synthesis activation does not change domain embedding snapshots."
        />
      </section>

      {loading ? <div className="border-t border-neutral-100 px-5 py-4 text-xs text-neutral-500">Loading provider settings...</div> : null}
    </div>
  );
}

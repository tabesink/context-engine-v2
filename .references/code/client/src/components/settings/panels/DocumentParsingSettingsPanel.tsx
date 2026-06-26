"use client";

import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import Image from "next/image";
import { toast } from "sonner";
import { SettingsRouteHeader } from "@/components/settings/settings-panel-structure";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { documentParserSettingsApi } from "@/lib/api/document-parser-settings";
import { aiSettingsApi } from "@/lib/api/ai-settings";
import { cn, errorMessage as getErrorMessage } from "@/lib/utils";
import { selectIsAdmin, useAuthStore } from "@/stores/auth-store";
import type { DocumentParserProfile, DocumentParserSettingsResponse, SecretStatus } from "@/types/document-parser-settings";
import {
  settingsProviderDetailClassName,
  settingsProviderLayoutClassName,
  settingsProviderListClassName,
} from "@/components/settings/settings-controls";

const statusClassName = "inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700";
const hiddenKeyMaskPlaceholder = "****************";
const inputClassName =
  "h-8 rounded-none border-0 border-b border-neutral-300 bg-neutral-50 px-2 text-sm text-neutral-900 shadow-none placeholder:text-neutral-400 focus-visible:border-neutral-500 focus-visible:ring-0";

type ParserProviderCatalogItem = {
  id: "docling" | "reducto";
  label: string;
  deployment: "local" | "cloud";
  secretName?: "REDUCTO_API_KEY";
  logoSrc: string;
  logoAlt: string;
};

const parserProviderCatalog: ParserProviderCatalogItem[] = [
  {
    id: "docling",
    label: "Docling",
    deployment: "local",
    logoSrc: "/docling.svg",
    logoAlt: "Docling logo",
  },
  {
    id: "reducto",
    label: "Reducto",
    deployment: "cloud",
    secretName: "REDUCTO_API_KEY",
    logoSrc: "/reducto.svg",
    logoAlt: "Reducto logo",
  },
];

function providerReadinessLabel(requiresSecret: boolean, secretStatus: SecretStatus): string {
  if (!requiresSecret || secretStatus === "present") return "Ready";
  return "Missing key";
}

function providerReadinessDotClass(requiresSecret: boolean, secretStatus: SecretStatus): string {
  if (!requiresSecret || secretStatus === "present") return "bg-emerald-500";
  return "bg-red-500";
}

function providerDeploymentDotClass(deployment: "local" | "cloud"): string {
  return deployment === "local" ? "bg-emerald-500" : "bg-sky-500";
}

function providerDeploymentLabel(deployment: "local" | "cloud"): string {
  return deployment === "local" ? "Local" : "Cloud";
}

function ProviderListItem({
  item,
  selected,
  secretStatus,
  isActive,
  activationBusy,
  onSelect,
  onMoveNext,
  onMovePrevious,
  onToggleActive,
}: {
  item: ParserProviderCatalogItem;
  selected: boolean;
  secretStatus: SecretStatus;
  isActive: boolean;
  activationBusy: boolean;
  onSelect: () => void;
  onMoveNext: () => void;
  onMovePrevious: () => void;
  onToggleActive: () => void;
}) {
  const requiresSecret = Boolean(item.secretName);
  return (
    <div
      className={cn(
        "relative flex w-full items-center border-b border-neutral-100 last:border-b-0",
        selected ? "bg-blue-50/70" : "bg-transparent",
      )}
    >
      {selected ? <span className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r bg-blue-600" aria-hidden /> : null}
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
          "flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors",
          !selected && "hover:bg-neutral-50/80",
        )}
      >
        <div className="grid h-9 w-9 shrink-0 place-items-center">
          <Image
            src={item.logoSrc}
            alt={item.logoAlt}
            width={36}
            height={36}
            unoptimized
            className="object-contain"
            style={{ height: 36, width: 36 }}
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-neutral-900">{item.label}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-neutral-600">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${providerReadinessDotClass(requiresSecret, secretStatus)}`}
              aria-hidden
            />
            <span className="truncate">{providerReadinessLabel(requiresSecret, secretStatus)}</span>
          </p>
        </div>
      </button>
      <div className="shrink-0 pr-4">
        <Switch
          checked={isActive}
          disabled={activationBusy}
          aria-label={`Toggle ${item.label}`}
          onCheckedChange={(checked) => {
            if (!checked || isActive) return;
            onToggleActive();
          }}
        />
      </div>
    </div>
  );
}

export function DocumentParsingSettingsPanel() {
  const isAdmin = useAuthStore(selectIsAdmin);
  const [parserSettings, setParserSettings] = React.useState<DocumentParserSettingsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [parserActionBusyById, setParserActionBusyById] = React.useState<Record<string, boolean>>({});
  const [selectedProvider, setSelectedProvider] = React.useState<"docling" | "reducto">("docling");
  const [reductoApiKeyInput, setReductoApiKeyInput] = React.useState("");
  const [reductoApiKeyVisible, setReductoApiKeyVisible] = React.useState(false);
  const [reductoApiKeySaveBusy, setReductoApiKeySaveBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const nextParserSettings = await documentParserSettingsApi.get();
      setParserSettings(nextParserSettings);
    } catch (nextError) {
      setError(getErrorMessage(nextError, "Failed to load parser settings"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!isAdmin) return;
    const task = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(task);
  }, [isAdmin, load]);

  const onActivateParserProfile = async (profileId: string) => {
    setParserActionBusyById((current) => ({ ...current, [profileId]: true }));
    setError(null);
    try {
      const next = await documentParserSettingsApi.update({ active_profile_id: profileId });
      setParserSettings(next);
    } catch (nextError) {
      setError(getErrorMessage(nextError, `Failed to activate parser profile '${profileId}'`));
    } finally {
      setParserActionBusyById((current) => ({ ...current, [profileId]: false }));
    }
  };

  const onSaveReductoApiKey = async () => {
    const value = reductoApiKeyInput.trim();
    if (!value) return;
    setReductoApiKeySaveBusy(true);
    setError(null);
    try {
      await aiSettingsApi.setProviderSecret("REDUCTO_API_KEY", { value });
      await load();
      toast.success("REDUCTO_API_KEY saved");
    } catch (nextError) {
      setError(getErrorMessage(nextError, "Failed to save REDUCTO_API_KEY"));
    } finally {
      setReductoApiKeySaveBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="px-5 py-4">
        <p className="text-[13px] font-medium text-neutral-900">Admin access required</p>
        <p className="mt-0.5 text-[11px] leading-4 text-neutral-600">
          Sign in with an admin account to configure parser providers.
        </p>
      </div>
    );
  }

  const parserProfiles = parserSettings?.profiles ?? [];
  const reductoSecretStatus: SecretStatus = parserSettings?.secret_status.REDUCTO_API_KEY ?? "missing";
  const secretStatusByProvider: Record<"docling" | "reducto", SecretStatus> = {
    docling: "present",
    reducto: reductoSecretStatus,
  };
  const selectedProviderItem = parserProviderCatalog.find((item) => item.id === selectedProvider) ?? parserProviderCatalog[0];
  const selectedProviderIndex = parserProviderCatalog.findIndex((item) => item.id === selectedProvider);
  const selectedProviderSecretStatus = secretStatusByProvider[selectedProvider];
  const profileByProviderId = Object.fromEntries(
    parserProfiles.map((profile) => [profile.provider, profile]),
  ) as Partial<Record<"docling" | "reducto", DocumentParserProfile>>;
  const showMaskedAcceptedPlaceholder =
    selectedProvider === "reducto" && selectedProviderSecretStatus === "present" && !reductoApiKeyVisible && reductoApiKeyInput.trim().length === 0;

  const moveProviderSelection = (direction: 1 | -1) => {
    const maxIndex = parserProviderCatalog.length - 1;
    const currentIndex = selectedProviderIndex < 0 ? 0 : selectedProviderIndex;
    const nextIndex = currentIndex + direction;
    const clampedIndex = nextIndex < 0 ? maxIndex : nextIndex > maxIndex ? 0 : nextIndex;
    setSelectedProvider(parserProviderCatalog[clampedIndex].id);
  };

  const onToggleParserActive = (providerId: "docling" | "reducto") => {
    const profile = profileByProviderId[providerId];
    if (!profile || profile.is_active) return;

    const catalogItem = parserProviderCatalog.find((item) => item.id === providerId);
    const requiresSecret = Boolean(catalogItem?.secretName);
    const secretStatus = secretStatusByProvider[providerId];
    if (requiresSecret && secretStatus === "missing") {
      const secretName = catalogItem?.secretName ?? "API key";
      toast.error(`${secretName} is missing. Save an API key before activating ${catalogItem?.label ?? "this parser"}.`);
      return;
    }

    if (!profile.is_enabled) {
      toast.error(`${profile.display_name} is disabled and cannot be activated.`);
      return;
    }

    void onActivateParserProfile(profile.id);
  };

  return (
    <div>
      <SettingsRouteHeader title="Document Parser" />

      <div className={settingsProviderLayoutClassName}>
        <div className={settingsProviderListClassName}>
          <div role="radiogroup" aria-label="Document parser providers" className="min-h-0 max-h-[260px] flex-1 overflow-y-auto lg:max-h-none">
            {parserProviderCatalog.map((item) => {
              const profile = profileByProviderId[item.id];
              const isActive = Boolean(profile?.is_active);
              const activationBusy = profile ? Boolean(parserActionBusyById[profile.id]) : false;
              return (
                <ProviderListItem
                  key={item.id}
                  item={item}
                  selected={selectedProvider === item.id}
                  secretStatus={secretStatusByProvider[item.id]}
                  isActive={isActive}
                  activationBusy={activationBusy}
                  onSelect={() => setSelectedProvider(item.id)}
                  onMoveNext={() => moveProviderSelection(1)}
                  onMovePrevious={() => moveProviderSelection(-1)}
                  onToggleActive={() => onToggleParserActive(item.id)}
                />
              );
            })}
          </div>
        </div>

        <div className={settingsProviderDetailClassName}>
          <div className="flex items-start gap-3 border-b border-neutral-100 pb-4">
            <div className="flex min-w-0 items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center">
                <Image
                  src={selectedProviderItem.logoSrc}
                  alt={selectedProviderItem.logoAlt}
                  width={40}
                  height={40}
                  unoptimized
                  className="object-contain"
                  style={{ height: 40, width: 40 }}
                />
              </div>
              <div className="min-w-0">
                <h3 className="text-[15px] font-medium leading-5 text-neutral-950">{selectedProviderItem.label}</h3>
                <p className={`${statusClassName} mt-1.5`}>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${providerDeploymentDotClass(selectedProviderItem.deployment)}`}
                    aria-hidden
                  />
                  {providerDeploymentLabel(selectedProviderItem.deployment)}
                </p>
              </div>
            </div>
          </div>

          {selectedProviderItem.id === "reducto" ? (
            <div className="space-y-1 border-b border-neutral-100 py-4">
              <div className="flex max-w-xl items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="relative">
                    <Input
                      id="parser-provider-secret-REDUCTO_API_KEY"
                      type={reductoApiKeyVisible ? "text" : "password"}
                      value={reductoApiKeyInput}
                      onChange={(event) => {
                        setReductoApiKeyInput(event.target.value);
                      }}
                      placeholder={showMaskedAcceptedPlaceholder ? hiddenKeyMaskPlaceholder : "Enter API Key..."}
                      aria-label="REDUCTO_API_KEY"
                      className={`${inputClassName} pr-9`}
                      autoComplete="off"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setReductoApiKeyVisible((current) => !current)}
                      className="absolute right-0 top-0 h-8 w-8 rounded-md border border-transparent text-neutral-500 hover:border-neutral-200 hover:bg-neutral-50 hover:text-neutral-800"
                      aria-label={reductoApiKeyVisible ? "Hide REDUCTO API key" : "Show REDUCTO API key"}
                    >
                      {reductoApiKeyVisible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </Button>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void onSaveReductoApiKey()}
                  disabled={reductoApiKeyInput.trim().length === 0 || reductoApiKeySaveBusy}
                  className="h-8 shrink-0 rounded-md border border-neutral-950 bg-neutral-950 px-3 text-white shadow-none hover:bg-neutral-800"
                >
                  {reductoApiKeySaveBusy ? "Saving..." : "Save"}
                </Button>
              </div>
              <p className="text-[11px] leading-4 text-neutral-600">
                Reducto requires a valid API key before it can be activated for extraction.
              </p>
            </div>
          ) : (
            <div className="space-y-1 border-b border-neutral-100 py-4">
              <p className="text-[13px] font-medium leading-5 text-neutral-900">Local runtime</p>
              <p className="text-[11px] leading-4 text-neutral-600">
                Docling runs locally and does not require an API key before extraction.
              </p>
            </div>
          )}
        </div>
      </div>

      {loading || error ? (
        <div className="space-y-3 border-t border-neutral-100 px-5 py-4">
          {loading ? <p className="text-xs text-neutral-500">Loading parser settings...</p> : null}
          {error ? (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { errorMessage as getErrorMessage } from "@/lib/utils";
import type { AIModelProfile } from "@/types/ai-settings";

import type { CreateKnowledgeGraphDomainPayload } from "@/lib/api/knowledge-graph-admin";

const DOMAIN_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function embeddingProfileLabel(profile: AIModelProfile): string {
  const dims = profile.dimensions ? ` · ${profile.dimensions} dims` : "";
  return `${profile.provider} · ${profile.model}${dims}`;
}

export function CreateDomainSheet({
  open,
  onOpenChange,
  embeddingProfiles,
  defaultEmbeddingProfileId,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  embeddingProfiles: AIModelProfile[];
  defaultEmbeddingProfileId: string;
  onCreate: (payload: CreateKnowledgeGraphDomainPayload) => Promise<void>;
}) {
  const [domainId, setDomainId] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [useCustomHostPort, setUseCustomHostPort] = React.useState(false);
  const [hostPort, setHostPort] = React.useState("");
  const [embeddingProfileId, setEmbeddingProfileId] = React.useState("");
  const [createBusy, setCreateBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const effectiveEmbeddingProfileId = embeddingProfileId || defaultEmbeddingProfileId || embeddingProfiles[0]?.id || "";

  const selectedEmbeddingProfile = React.useMemo(
    () => embeddingProfiles.find((profile) => profile.id === effectiveEmbeddingProfileId) ?? null,
    [effectiveEmbeddingProfileId, embeddingProfiles],
  );

  const resetForm = React.useCallback(() => {
    setDomainId("");
    setDisplayName("");
    setUseCustomHostPort(false);
    setHostPort("");
    setEmbeddingProfileId(defaultEmbeddingProfileId || embeddingProfiles[0]?.id || "");
    setCreateBusy(false);
    setError(null);
  }, [defaultEmbeddingProfileId, embeddingProfiles]);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedDomainId = domainId.trim();
    const trimmedDisplayName = displayName.trim();
    const hostPortRaw = useCustomHostPort ? hostPort.trim() : "";
    const parsedHostPort = hostPortRaw ? Number.parseInt(hostPortRaw, 10) : undefined;

    if (!trimmedDomainId) {
      setError("Domain ID is required.");
      return;
    }
    if (!DOMAIN_ID_PATTERN.test(trimmedDomainId)) {
      setError("Domain ID must use lowercase letters, numbers, and single hyphens.");
      return;
    }
    const invalidHostPort =
      hostPortRaw !== "" && (!Number.isInteger(parsedHostPort) || parsedHostPort === undefined || parsedHostPort < 1 || parsedHostPort > 65535);
    if (invalidHostPort) {
      setError("Host port must be an integer between 1 and 65535");
      return;
    }
    if (!effectiveEmbeddingProfileId) {
      setError("Select an embedding model before creating a domain");
      return;
    }

    setCreateBusy(true);
    setError(null);
    try {
      await onCreate({
        domain_id: trimmedDomainId,
        display_name: trimmedDisplayName || undefined,
        host_port: parsedHostPort,
        embedding_profile_id: effectiveEmbeddingProfileId,
      });
      resetForm();
      onOpenChange(false);
    } catch (nextError) {
      setError(getErrorMessage(nextError, "Failed to create domain"));
    } finally {
      setCreateBusy(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setError(null);
      setCreateBusy(false);
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="right-0 top-0 h-dvh w-full max-w-md translate-x-0 translate-y-0 rounded-none border-l border-neutral-200 bg-white p-0">
        <DialogHeader className="border-b border-neutral-100 p-5">
          <DialogTitle className="text-sm font-semibold text-neutral-950">Create LightRAG Domain</DialogTitle>
          <DialogDescription className="text-xs leading-5 text-neutral-600">
            Create an isolated domain. The selected embedding profile is locked after creation.
          </DialogDescription>
        </DialogHeader>

        <form className="flex h-full flex-col" onSubmit={onSubmit} aria-label="Create LightRAG Domain sheet">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            <div className="space-y-1.5">
              <Label htmlFor="kg-sheet-domain-id" className="text-xs font-medium text-neutral-900">
                Domain ID
              </Label>
              <Input
                id="kg-sheet-domain-id"
                placeholder="fatigue"
                value={domainId}
                onChange={(event) => setDomainId(event.target.value)}
                className="h-8 rounded-md border-neutral-200 bg-white font-mono text-xs"
                autoCapitalize="none"
                autoComplete="off"
                required
              />
              <p className="text-[10px] text-neutral-500">Lowercase letters, numbers, and hyphens only.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="kg-sheet-display-name" className="text-xs font-medium text-neutral-900">
                Display name (optional)
              </Label>
              <Input
                id="kg-sheet-display-name"
                placeholder="Fatigue Manuals"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                className="h-8 rounded-md border-neutral-200 bg-white text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="kg-sheet-embedding-profile" className="text-xs font-medium text-neutral-900">
                Embedding profile
              </Label>
              <Select value={effectiveEmbeddingProfileId} onValueChange={setEmbeddingProfileId}>
                <SelectTrigger id="kg-sheet-embedding-profile" className="h-8 rounded-md border-neutral-200 bg-white text-xs shadow-none">
                  <SelectValue placeholder="Select embedding profile" />
                </SelectTrigger>
                <SelectContent className="rounded-md border-neutral-200 shadow-none">
                  {embeddingProfiles.map((profile) => (
                    <SelectItem key={profile.id} value={profile.id}>
                      {embeddingProfileLabel(profile)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] leading-4 text-neutral-600">
                {selectedEmbeddingProfile?.dimensions
                  ? `Locked after creation · ${selectedEmbeddingProfile.dimensions} dimensions.`
                  : "Locked after creation."}
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium text-neutral-900">Host port</Label>
              <div className="space-y-1.5" role="radiogroup" aria-label="Host port mode">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!useCustomHostPort}
                  onClick={() => {
                    setUseCustomHostPort(false);
                    setHostPort("");
                  }}
                  className="flex min-h-6 w-full items-center gap-2 text-left text-sm text-neutral-700"
                >
                  <span className={`inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border ${!useCustomHostPort ? "border-neutral-900" : "border-neutral-300"}`}>
                    {!useCustomHostPort ? <span className="size-1.5 rounded-full bg-neutral-900" /> : null}
                  </span>
                  <span>Auto-assign available port</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={useCustomHostPort}
                  onClick={() => setUseCustomHostPort(true)}
                  className="flex min-h-6 w-full items-center gap-2 text-left text-sm text-neutral-700"
                >
                  <span className={`inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border ${useCustomHostPort ? "border-neutral-900" : "border-neutral-300"}`}>
                    {useCustomHostPort ? <span className="size-1.5 rounded-full bg-neutral-900" /> : null}
                  </span>
                  <span>Use custom port</span>
                </button>
              </div>
              {useCustomHostPort ? (
                <div className="space-y-1.5">
                  <Label htmlFor="kg-sheet-host-port" className="text-xs font-medium text-neutral-900">
                    Custom port
                  </Label>
                  <Input
                    id="kg-sheet-host-port"
                    type="number"
                    min={1}
                    max={65535}
                    placeholder="9621"
                    value={hostPort}
                    onChange={(event) => setHostPort(event.target.value)}
                    className="h-8 rounded-md border-neutral-200 bg-white font-mono text-xs"
                  />
                </div>
              ) : null}
            </div>

            {error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          </div>

          <DialogFooter className="border-t border-neutral-100 p-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-md border-neutral-200 bg-white text-sm"
              disabled={createBusy}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={createBusy} className="h-8 rounded-md border border-neutral-950 bg-neutral-950 px-3 text-sm text-white hover:bg-neutral-800">
              {createBusy ? "Creating..." : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

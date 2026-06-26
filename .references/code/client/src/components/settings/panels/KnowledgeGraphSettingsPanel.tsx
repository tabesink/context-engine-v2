"use client";

import * as React from "react";
import { SettingsSectionTitle } from "@/components/settings/settings-panel-structure";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { aiSettingsApi } from "@/lib/api/ai-settings";
import {
  knowledgeGraphAdminApi,
  type CreateKnowledgeGraphDomainPayload,
  type KnowledgeGraphDomain,
} from "@/lib/api/knowledge-graph-admin";
import { mapKnowledgeGraphDomainToGridItem } from "@/components/settings/panels/domains/domain-presentation";
import { DomainGrid } from "@/components/settings/panels/domains/domain-grid";
import { CreateDomainSheet } from "@/components/settings/panels/domains/create-domain-sheet";
import { errorMessage as getErrorMessage } from "@/lib/utils";
import { selectIsAdmin, useAuthStore } from "@/stores/auth-store";
import type { AIModelProfile } from "@/types/ai-settings";

type DomainAction = "up" | "down" | "applyProviderConfig" | "delete";
type ConfirmableAction = "delete";

const panelClassName = "rounded-lg border border-neutral-200 bg-white p-4";
const textButtonClassName = "h-8 rounded-md px-3 text-sm shadow-none";
const ghostButtonClassName =
  "h-8 rounded-md border border-neutral-200 bg-white px-3 text-sm text-neutral-700 shadow-none hover:bg-neutral-50";

export function KnowledgeGraphSettingsPanel() {
  const isAdmin = useAuthStore(selectIsAdmin);
  const [domains, setDomains] = React.useState<KnowledgeGraphDomain[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [actionBusyByDomain, setActionBusyByDomain] = React.useState<Record<string, DomainAction | null>>({});
  const [confirmAction, setConfirmAction] = React.useState<{ domainId: string; action: ConfirmableAction } | null>(null);
  const [createSheetOpen, setCreateSheetOpen] = React.useState(false);
  const [embeddingProfiles, setEmbeddingProfiles] = React.useState<AIModelProfile[]>([]);
  const [defaultEmbeddingProfileId, setDefaultEmbeddingProfileId] = React.useState("");
  const domainGridItems = React.useMemo(() => domains.map((domain) => mapKnowledgeGraphDomainToGridItem(domain)), [domains]);

  const loadDomains = React.useCallback(async () => {
    setLoading(true);
    try {
      const list = await knowledgeGraphAdminApi.list();
      setDomains(list);
    } catch (nextError) {
      setError(getErrorMessage(nextError, "Failed to load LightRAG Domains"));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshDomains = React.useCallback(async () => {
    setError(null);
    setNotice(null);
    await loadDomains();
  }, [loadDomains]);

  React.useEffect(() => {
    if (!isAdmin) return;
    const task = window.setTimeout(() => {
      void refreshDomains();
    }, 0);
    return () => window.clearTimeout(task);
  }, [isAdmin, refreshDomains]);

  React.useEffect(() => {
    if (!isAdmin) return;
    const task = window.setTimeout(async () => {
      try {
        const settings = await aiSettingsApi.get();
        const enabledEmbeddings = settings.profiles.filter(
          (profile) => profile.kind === "embedding" && profile.is_enabled,
        );
        setEmbeddingProfiles(enabledEmbeddings);
        setDefaultEmbeddingProfileId(settings.defaults.embedding_profile_id);
      } catch {
        // Load/create flow handles surfaced API errors.
      }
    }, 0);
    return () => window.clearTimeout(task);
  }, [isAdmin]);

  const runAction = async (domainId: string, action: DomainAction) => {
    setActionBusyByDomain((prev) => ({ ...prev, [domainId]: action }));
    setError(null);
    setNotice(null);
    try {
      if (action === "up") await knowledgeGraphAdminApi.up(domainId);
      if (action === "down") await knowledgeGraphAdminApi.down(domainId);
      if (action === "applyProviderConfig") await knowledgeGraphAdminApi.applyProviderConfig(domainId);
      if (action === "delete") await knowledgeGraphAdminApi.remove(domainId);
      await refreshDomains();
    } catch (nextError) {
      setError(getErrorMessage(nextError, `Failed to ${action} domain`));
    } finally {
      setActionBusyByDomain((prev) => ({ ...prev, [domainId]: null }));
    }
  };

  const onCreate = async (payload: CreateKnowledgeGraphDomainPayload) => {
    setError(null);
    setNotice(null);
    try {
      await knowledgeGraphAdminApi.create(payload);
      await refreshDomains();
      setNotice(`Domain ${payload.domain_id} created. Click Start when ready.`);
    } catch (nextError) {
      throw new Error(getErrorMessage(nextError, "Failed to create domain"));
    }
  };

  const onConfirmAction = async () => {
    if (!confirmAction) return;
    const { domainId, action } = confirmAction;
    setConfirmAction(null);
    await runAction(domainId, action);
  };

  if (!isAdmin) {
    return (
      <div className={panelClassName}>
        <p className="text-[13px] font-medium text-neutral-900">Admin access required</p>
        <p className="mt-0.5 text-[11px] leading-4 text-neutral-600">
          Sign in with an admin account to manage LightRAG Domains.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 bg-white">
      <section className="space-y-3">
        <SettingsSectionTitle title="Domains" />

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" aria-live="polite" className="text-sm text-neutral-600">
            {notice}
          </p>
        ) : null}

        <DomainGrid
          items={domainGridItems}
          loading={loading}
          actionBusyByDomain={actionBusyByDomain}
          onAction={(domainId, action) => {
            void runAction(domainId, action);
          }}
          onDeleteRequest={(domainId) => setConfirmAction({ domainId, action: "delete" })}
          onCreateRequest={() => setCreateSheetOpen(true)}
        />
      </section>

      <AlertDialog open={Boolean(confirmAction)} onOpenChange={(open) => !open && setConfirmAction(null)}>
        <AlertDialogContent className="rounded-lg border-neutral-200 bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete domain?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the domain from active use and archives its runtime files. Local document records are preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm" className={ghostButtonClassName}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction size="sm" variant="destructive" className={textButtonClassName} onClick={() => void onConfirmAction()}>
              Delete domain
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CreateDomainSheet
        open={createSheetOpen}
        onOpenChange={setCreateSheetOpen}
        embeddingProfiles={embeddingProfiles}
        defaultEmbeddingProfileId={defaultEmbeddingProfileId}
        onCreate={onCreate}
      />
    </div>
  );
}


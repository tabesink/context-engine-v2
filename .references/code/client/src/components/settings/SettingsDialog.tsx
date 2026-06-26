"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as React from "react";
import { Bot, Library, Settings, UserRound, X } from "lucide-react";
import { AIModelSettingsPanel } from "@/components/settings/panels/AIModelSettingsPanel";
import { DocumentParsingSettingsPanel } from "@/components/settings/panels/DocumentParsingSettingsPanel";
import { SettingsRouteHeader } from "@/components/settings/settings-panel-structure";
import {
  settingsDialogOverlayClassName,
  settingsDialogShellClassName,
  settingsNavButtonClassName,
  settingsPanelContentClassName,
  settingsSidebarClassName,
} from "@/components/settings/settings-controls";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AccountSettingsPanel } from "@/components/settings/panels/AccountSettingsPanel";
import { GeneralSettingsPanel } from "@/components/settings/panels/GeneralSettingsPanel";
import { KnowledgeGraphSettingsPanel } from "@/components/settings/panels/KnowledgeGraphSettingsPanel";
import { selectIsAdmin, useAuthStore } from "@/stores/auth-store";
import {
  closeSettingsDialog,
  setSettingsDialogOpen,
  setSettingsDialogRoute,
  useSettingsDialogStore,
  type SettingsRoute,
} from "@/stores/settings-dialog-store";
import type { ComponentType } from "react";

function ParsingProviderIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 12V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="M10 16h2v6" />
      <path d="M10 22h4" />
      <rect x="2" y="16" width="4" height="6" rx="2" />
    </svg>
  );
}

const ROUTES: Array<{
  id: SettingsRoute;
  label: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  { id: "general", label: "General", icon: Settings },
  { id: "account", label: "Users", icon: UserRound },
  { id: "knowledge-graph", label: "Domains", icon: Library },
  { id: "provider", label: "Model Provider", icon: Bot },
  { id: "document-parsing", label: "Document Parser", icon: ParsingProviderIcon },
];

export function SettingsDialog() {
  const isOpen = useSettingsDialogStore((state) => state.isOpen);
  const route = useSettingsDialogStore((state) => state.route);
  const isAdmin = useAuthStore(selectIsAdmin);
  const previouslyFocusedElementRef = React.useRef<HTMLElement | null>(null);
  const wasOpenRef = React.useRef(false);

  const allowedRoutes = React.useMemo(
    () => ROUTES.filter((item) => (item.id !== "provider" && item.id !== "document-parsing") || isAdmin),
    [isAdmin],
  );
  React.useEffect(() => {
    if (allowedRoutes.some((item) => item.id === route)) return;
    const fallbackRoute = allowedRoutes[0]?.id;
    if (fallbackRoute) setSettingsDialogRoute(fallbackRoute);
  }, [allowedRoutes, route]);

  React.useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const active = document.activeElement;
      previouslyFocusedElementRef.current = active instanceof HTMLElement ? active : null;
    }

    if (!isOpen && wasOpenRef.current && previouslyFocusedElementRef.current) {
      previouslyFocusedElementRef.current.focus();
      previouslyFocusedElementRef.current = null;
    }

    wasOpenRef.current = isOpen;
  }, [isOpen]);

  const activeRouteLabel = allowedRoutes.find((item) => item.id === route)?.label ?? "General";
  const panelOwnsHeading = route === "account" || route === "provider" || route === "document-parsing";

  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={setSettingsDialogOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={settingsDialogOverlayClassName} />

        <DialogPrimitive.Content className={settingsDialogShellClassName}>
          <DialogPrimitive.Title className="sr-only">Settings</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Configure account access, LightRAG Domains, provider credentials, and workspace defaults.
          </DialogPrimitive.Description>

          <div className="grid h-full min-h-0 grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)]">
            <aside className={`${settingsSidebarClassName} border-b md:border-b-0`} aria-label="Settings navigation">
              <div className="px-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Close settings"
                  onClick={closeSettingsDialog}
                  className="rounded-md text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                >
                  <X className="size-4" />
                </Button>
              </div>

              <ScrollArea className="mt-3 min-h-0 max-h-[220px] flex-1 md:max-h-none">
                <nav className="space-y-1 pr-2" aria-label="Settings sections" id="settings-sections-nav">
                  {allowedRoutes.map((item) => {
                    const Icon = item.icon;
                    const active = route === item.id;
                    const panelId = `settings-panel-${item.id}`;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSettingsDialogRoute(item.id)}
                        className={`${settingsNavButtonClassName} ${
                          active
                            ? "bg-white text-neutral-950"
                            : "text-neutral-600 hover:bg-white hover:text-neutral-900"
                        }`}
                        aria-current={active ? "page" : undefined}
                        aria-controls={panelId}
                      >
                        <Icon className="size-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </ScrollArea>
            </aside>

            <section
              className="relative flex min-h-0 flex-col bg-white"
              role="region"
              aria-label="Settings content"
              aria-live="polite"
            >
              <ScrollArea className="min-h-0 flex-1">
                {route === "provider" ? (
                  <AIModelSettingsPanel />
                ) : route === "document-parsing" ? (
                  <DocumentParsingSettingsPanel />
                ) : (
                  <div className={settingsPanelContentClassName} id={`settings-panel-${route}`}>
                    {!panelOwnsHeading ? <SettingsRouteHeader title={activeRouteLabel} /> : null}
                    <div className={panelOwnsHeading ? "pr-14" : "px-5 py-4 pr-14"}>
                      {route === "general" ? <GeneralSettingsPanel /> : null}
                      {route === "account" ? <AccountSettingsPanel embedded /> : null}
                      {route === "knowledge-graph" ? <KnowledgeGraphSettingsPanel /> : null}
                    </div>
                  </div>
                )}
              </ScrollArea>
            </section>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

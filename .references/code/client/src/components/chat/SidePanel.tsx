"use client";

import { ArrowLeftFromLine, ArrowRightFromLine } from "lucide-react";
import { SessionContextNavigation } from "@/components/chat/SessionContextNavigation";
import { SourceInspectorPane } from "@/components/chat/SourceInspectorPane";
import { SIDE_PANEL_TOGGLE_ROW_CLASS } from "@/components/layout/route-page-chrome";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import type {
  SessionContextEntry,
  SessionContextFilter,
  SessionContextLedger,
} from "@/lib/session-context-ledger";
import type {
  PipelineProgressEvent,
  SourceNavigatorState,
} from "@/types/chat";

type SidePanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ledger: SessionContextLedger;
  selectedEntryKey?: string;
  activeAssistantMessageId?: string;
  onFilterChange?: (filter: SessionContextFilter) => void;
  onEntrySelect?: (entry: SessionContextEntry) => void;
  onPinToggle?: (entryKey: string, pinned: boolean) => void;
  sourceNavigator: SourceNavigatorState;
  retrievalSummary?: string;
  progressItems?: PipelineProgressEvent[];
};

export function SidePanel({
  open,
  onOpenChange,
  ledger,
  selectedEntryKey,
  activeAssistantMessageId,
  onFilterChange,
  onEntrySelect,
  onPinToggle,
  sourceNavigator,
  retrievalSummary,
  progressItems = [],
}: SidePanelProps) {
  const content = (
    <PanelContent
      ledger={ledger}
      selectedEntryKey={selectedEntryKey}
      activeAssistantMessageId={activeAssistantMessageId}
      onFilterChange={onFilterChange}
      onEntrySelect={onEntrySelect}
      onPinToggle={onPinToggle}
      sourceNavigator={sourceNavigator}
      retrievalSummary={retrievalSummary}
      progressItems={progressItems}
      onTogglePanel={() => onOpenChange(!open)}
    />
  );

  return (
    <>
      <aside
        className={cn(
          "hidden h-full min-h-0 shrink-0 flex-col bg-background p-3 lg:flex",
          open ? "w-[clamp(760px,58vw,1280px)]" : "w-auto",
        )}
      >
        {open ? content : (
          <ContextPanelToggleRow
            expanded={open}
            onClick={() => onOpenChange(!open)}
          />
        )}
      </aside>
      <div
        className={cn(
          "fixed inset-0 z-50 bg-black/20 transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={() => onOpenChange(false)}
        aria-hidden={!open}
      >
        <div
          className={cn(
            "ml-auto flex h-full w-[min(100vw,400px)] transform flex-col border-l border-border bg-background p-3 transition-transform",
            open ? "translate-x-0" : "translate-x-full",
          )}
          onClick={(event) => event.stopPropagation()}
        >
          {content}
        </div>
      </div>
    </>
  );
}

function PanelContent({
  ledger,
  selectedEntryKey,
  activeAssistantMessageId,
  onFilterChange,
  onEntrySelect,
  onPinToggle,
  sourceNavigator,
  retrievalSummary,
  progressItems,
  onTogglePanel,
}: {
  ledger: SessionContextLedger;
  selectedEntryKey?: string;
  activeAssistantMessageId?: string;
  onFilterChange?: (filter: SessionContextFilter) => void;
  onEntrySelect?: (entry: SessionContextEntry) => void;
  onPinToggle?: (entryKey: string, pinned: boolean) => void;
  sourceNavigator: SourceNavigatorState;
  retrievalSummary?: string;
  progressItems: PipelineProgressEvent[];
  onTogglePanel: () => void;
}) {
  return (
    <Card className="flex min-h-0 w-full flex-1 flex-col gap-0 overflow-hidden rounded-lg border-border py-0 shadow-none">
      <CardContent className="flex min-h-0 flex-1 flex-col gap-2 px-0 pt-0">
        <ContextStatusStrip
          retrievalSummary={retrievalSummary}
          progressItems={progressItems}
        />
        <ResizablePanelGroup
          orientation="horizontal"
          className="h-full min-h-0 bg-background"
        >
          <ResizablePanel
            defaultSize="33%"
            minSize="20%"
            maxSize="45%"
            className="min-w-0"
          >
            <div className="flex h-full min-h-0 min-w-0 flex-col bg-muted/30">
              <ScrollArea className="min-h-0 flex-1 px-2 pb-2 pt-2">
                <div className="pt-1">
                  <SessionContextNavigation
                    ledger={ledger}
                    selectedEntryKey={selectedEntryKey}
                    activeAssistantMessageId={activeAssistantMessageId}
                    onFilterChange={onFilterChange}
                    onEntrySelect={onEntrySelect}
                    onPinToggle={onPinToggle}
                    headerToggle={(
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={onTogglePanel}
                        className="-mt-1 size-8 shrink-0 text-muted-foreground"
                        aria-label="Collapse context panel"
                      >
                        <ArrowRightFromLine className="size-4" aria-hidden />
                      </Button>
                    )}
                  />
                </div>
              </ScrollArea>
            </div>
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel
            defaultSize="67%"
            minSize="55%"
            className="min-w-0"
          >
            <ScrollArea className="h-full min-h-0 px-4 pb-4">
              <SourceInspectorPane sourceNavigator={sourceNavigator} />
            </ScrollArea>
          </ResizablePanel>
        </ResizablePanelGroup>
      </CardContent>
    </Card>
  );
}

function ContextPanelToggleRow({
  expanded,
  onClick,
}: {
  expanded: boolean;
  onClick: () => void;
}) {
  return (
    <div className={SIDE_PANEL_TOGGLE_ROW_CLASS}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onClick}
        className="-mt-1 size-8 shrink-0 text-muted-foreground"
        aria-label={expanded ? "Collapse context panel" : "Expand context panel"}
      >
        {expanded ? (
          <ArrowRightFromLine className="size-4" aria-hidden />
        ) : (
          <ArrowLeftFromLine className="size-4" aria-hidden />
        )}
      </Button>
    </div>
  );
}

function ContextStatusStrip({
  retrievalSummary,
  progressItems,
}: {
  retrievalSummary?: string;
  progressItems: PipelineProgressEvent[];
}) {
  const latestProgress = progressItems[progressItems.length - 1];
  if (!latestProgress && !retrievalSummary) return null;

  const primaryText = latestProgress?.message
    ?? retrievalSummary
    ?? "";
  const secondaryText = latestProgress && retrievalSummary ? retrievalSummary : undefined;
  const status: PipelineProgressEvent["status"] | "idle" = latestProgress?.status
    ?? (retrievalSummary ? "complete" : "idle");
  const statusClassName: Record<PipelineProgressEvent["status"] | "idle", string> = {
    running: "bg-blue-500",
    complete: "bg-green-500",
    warning: "bg-orange-500",
    failed: "bg-red-500",
    idle: "bg-muted-foreground",
  };

  return (
    <div className="mx-3 mt-3 rounded-md border border-border bg-muted px-2.5 py-2 text-xs leading-5">
      <div className="flex items-start gap-2">
        <span
          className={cn(
            "mt-2 size-1.5 shrink-0 rounded-full",
            statusClassName[status],
          )}
          aria-hidden
        />
        <div className="min-w-0">
          <p className="text-foreground">{primaryText}</p>
          {secondaryText ? (
            <p className="mt-0.5 text-muted-foreground">{secondaryText}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

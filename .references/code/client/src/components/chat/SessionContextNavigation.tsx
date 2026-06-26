"use client";

import type { ReactNode } from "react";
import { FileText, ImageIcon, Pin, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  getFilteredSessionContextEntries,
  type SessionContextEntry,
  type SessionContextFilter,
  type SessionContextLedger,
} from "@/lib/session-context-ledger";

type SessionContextNavigationProps = {
  ledger: SessionContextLedger;
  selectedEntryKey?: string;
  activeAssistantMessageId?: string;
  onFilterChange?: (filter: SessionContextFilter) => void;
  onEntrySelect?: (entry: SessionContextEntry) => void;
  onPinToggle?: (entryKey: string, pinned: boolean) => void;
  headerToggle?: ReactNode;
};

const FILTERS: Array<{ id: SessionContextFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "this-answer", label: "This answer" },
  { id: "pinned", label: "Pinned" },
];

export function SessionContextNavigation({
  ledger,
  selectedEntryKey,
  activeAssistantMessageId,
  onFilterChange,
  onEntrySelect,
  onPinToggle,
  headerToggle,
}: SessionContextNavigationProps) {
  const entries = getFilteredSessionContextEntries(ledger, activeAssistantMessageId);
  const { currentAnswerEntries, earlierEntries } = splitEntries(entries, activeAssistantMessageId);
  const showGroups = ledger.filter === "all" && Boolean(activeAssistantMessageId);

  return (
    <div className="space-y-3">
      <header className="space-y-2 px-1">
        <div className="flex items-center gap-1.5">
          {headerToggle}
          <p className="text-sm font-medium tracking-tight text-foreground">Context</p>
        </div>
        <div className="flex items-center gap-1">
          {FILTERS.map((filter) => {
            const selected = ledger.filter === filter.id;
            return (
              <Button
                key={filter.id}
                type="button"
                variant="ghost"
                size="sm"
                className={cn(
                  "h-7 rounded-md px-2 text-xs",
                  selected && "bg-muted text-foreground",
                )}
                aria-pressed={selected}
                onClick={() => onFilterChange?.(filter.id)}
              >
                {filter.label}
              </Button>
            );
          })}
        </div>
      </header>

      {entries.length === 0 ? (
        <p className="px-1 text-xs leading-5 text-muted-foreground">
          Retrieved evidence appears here after a query.
        </p>
      ) : null}

      {showGroups ? (
        <div className="space-y-3">
          {currentAnswerEntries.length > 0 ? (
            <EntryGroup
              title="This answer"
              entries={currentAnswerEntries}
              selectedEntryKey={selectedEntryKey}
              onEntrySelect={onEntrySelect}
              onPinToggle={onPinToggle}
            />
          ) : null}
          {earlierEntries.length > 0 ? (
            <EntryGroup
              title="Earlier in session"
              entries={earlierEntries}
              selectedEntryKey={selectedEntryKey}
              onEntrySelect={onEntrySelect}
              onPinToggle={onPinToggle}
            />
          ) : null}
        </div>
      ) : (
        <EntryList
          entries={entries}
          selectedEntryKey={selectedEntryKey}
          onEntrySelect={onEntrySelect}
          onPinToggle={onPinToggle}
        />
      )}
    </div>
  );
}

function EntryGroup({
  title,
  entries,
  selectedEntryKey,
  onEntrySelect,
  onPinToggle,
}: {
  title: string;
  entries: SessionContextEntry[];
  selectedEntryKey?: string;
  onEntrySelect?: (entry: SessionContextEntry) => void;
  onPinToggle?: (entryKey: string, pinned: boolean) => void;
}) {
  return (
    <section className="space-y-1.5">
      <p className="px-1 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">{title}</p>
      <EntryList
        entries={entries}
        selectedEntryKey={selectedEntryKey}
        onEntrySelect={onEntrySelect}
        onPinToggle={onPinToggle}
      />
    </section>
  );
}

function EntryList({
  entries,
  selectedEntryKey,
  onEntrySelect,
  onPinToggle,
}: {
  entries: SessionContextEntry[];
  selectedEntryKey?: string;
  onEntrySelect?: (entry: SessionContextEntry) => void;
  onPinToggle?: (entryKey: string, pinned: boolean) => void;
}) {
  return (
    <ul className="space-y-1">
      {entries.map((entry) => {
        const selected = entry.key === selectedEntryKey;
        return (
          <li key={entry.key}>
            <div
              role="button"
              tabIndex={0}
              className={cn(
                "w-full rounded-md border border-transparent px-2 py-2 text-left transition-colors hover:bg-muted/70",
                selected && "border-border bg-muted/70",
              )}
              onClick={() => onEntrySelect?.(entry)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onEntrySelect?.(entry);
                }
              }}
            >
              <div className="flex min-w-0 items-start gap-2">
                <span className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden>
                  <EntryKindIcon kind={entry.kind} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium leading-5 text-foreground">{entry.title}</p>
                  {entry.snippet ? (
                    <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {entry.snippet}
                    </p>
                  ) : null}
                  <p className="mt-0.5 text-[10px] font-mono text-muted-foreground">
                    {entry.locator.kind} • seen {entry.hitCount}x
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn("size-6 rounded-md text-muted-foreground", entry.pinned && "text-foreground")}
                  aria-label={entry.pinned ? "Unpin source" : "Pin source"}
                  onClick={(event) => {
                    event.stopPropagation();
                    onPinToggle?.(entry.key, !entry.pinned);
                  }}
                >
                  <Pin className={cn("size-3.5", entry.pinned && "fill-current")} aria-hidden />
                </Button>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function EntryKindIcon({ kind }: { kind: SessionContextEntry["kind"] }) {
  if (kind === "figure") return <ImageIcon className="size-3.5" />;
  if (kind === "table") return <Table2 className="size-3.5" />;
  return <FileText className="size-3.5" />;
}

function splitEntries(entries: SessionContextEntry[], activeAssistantMessageId?: string) {
  if (!activeAssistantMessageId) {
    return {
      currentAnswerEntries: entries,
      earlierEntries: [] as SessionContextEntry[],
    };
  }

  const currentAnswerEntries: SessionContextEntry[] = [];
  const earlierEntries: SessionContextEntry[] = [];

  for (const entry of entries) {
    if (entry.seenInTurnIds.includes(activeAssistantMessageId)) {
      currentAnswerEntries.push(entry);
    } else {
      earlierEntries.push(entry);
    }
  }

  return { currentAnswerEntries, earlierEntries };
}

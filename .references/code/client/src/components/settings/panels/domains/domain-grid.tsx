"use client";

import * as React from "react";

import { getDomainPresentation } from "./domain-presentation";
import { DomainCard } from "./domain-card";
import { type DomainGridFilter, DomainGridToolbar } from "./domain-grid-toolbar";
import { DomainGridSkeleton } from "./domain-grid-skeleton";
import type { DomainGridItem } from "./types";

type DomainAction = "up" | "down" | "applyProviderConfig" | "delete";

function matchesFilter(item: DomainGridItem, filter: DomainGridFilter): boolean {
  if (filter === "all") return true;
  if (filter === "running") return item.lifecycle === "running";
  if (filter === "stopped") return item.lifecycle === "stopped";
  const presentation = getDomainPresentation(item);
  return presentation.tone === "attention" || presentation.tone === "danger";
}

function matchesQuery(item: DomainGridItem, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return (
    item.displayName.toLowerCase().includes(normalized) ||
    item.id.toLowerCase().includes(normalized) ||
    (item.embeddingModel || "").toLowerCase().includes(normalized)
  );
}

export function DomainGrid({
  items,
  loading,
  actionBusyByDomain,
  onAction,
  onDeleteRequest,
  onCreateRequest,
}: {
  items: DomainGridItem[];
  loading: boolean;
  actionBusyByDomain: Record<string, DomainAction | null>;
  onAction: (domainId: string, action: Exclude<DomainAction, "delete">) => void;
  onDeleteRequest: (domainId: string) => void;
  onCreateRequest: () => void;
}) {
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<DomainGridFilter>("all");

  const counts = React.useMemo<Record<DomainGridFilter, number>>(
    () => ({
      all: items.length,
      running: items.filter((item) => item.lifecycle === "running").length,
      stopped: items.filter((item) => item.lifecycle === "stopped").length,
      attention: items.filter((item) => {
        const tone = getDomainPresentation(item).tone;
        return tone === "attention" || tone === "danger";
      }).length,
    }),
    [items],
  );

  const visibleItems = React.useMemo(
    () => items.filter((item) => matchesFilter(item, filter) && matchesQuery(item, query)),
    [filter, items, query],
  );

  return (
    <section className="space-y-3" aria-label="LightRAG Domains grid">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-neutral-900">LightRAG Domains</p>
      </div>

      <DomainGridToolbar
        activeFilter={filter}
        counts={counts}
        query={query}
        onFilterChange={setFilter}
        onQueryChange={setQuery}
        onCreateRequest={onCreateRequest}
      />

      {loading ? (
        <div role="status" aria-live="polite" className="space-y-2">
          <span className="sr-only">Loading Domains</span>
          <DomainGridSkeleton />
        </div>
      ) : visibleItems.length === 0 ? (
        <div role="status" aria-live="polite" className="rounded-lg border border-neutral-200 bg-neutral-50 p-6 text-center">
          <p className="text-sm font-medium text-neutral-900">No Domains found</p>
          <p className="mt-1 text-xs text-neutral-600">Try another search or filter.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <button
            type="button"
            className="flex min-h-40 flex-col items-start justify-center rounded-lg border border-dashed border-neutral-300 bg-neutral-50 p-4 text-left text-neutral-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            onClick={onCreateRequest}
            aria-label="Create domain"
          >
            <span className="text-sm font-medium text-neutral-900">Create domain</span>
            <span className="mt-1 text-xs">Open the create sheet to provision a new domain.</span>
          </button>

          {visibleItems.map((item) => (
            <DomainCard
              key={item.id}
              item={item}
              presentation={getDomainPresentation(item)}
              busyAction={actionBusyByDomain[item.id] ?? null}
              onAction={onAction}
              onDeleteRequest={onDeleteRequest}
            />
          ))}
        </div>
      )}
    </section>
  );
}

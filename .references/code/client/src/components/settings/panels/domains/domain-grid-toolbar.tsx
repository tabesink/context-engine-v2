"use client";

import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type DomainGridFilter = "all" | "running" | "stopped" | "attention";

const FILTERS: { value: DomainGridFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "running", label: "Running" },
  { value: "stopped", label: "Stopped" },
  { value: "attention", label: "Needs attention" },
];

export function DomainGridToolbar({
  activeFilter,
  counts,
  query,
  onFilterChange,
  onQueryChange,
  onCreateRequest,
}: {
  activeFilter: DomainGridFilter;
  counts: Record<DomainGridFilter, number>;
  query: string;
  onFilterChange: (next: DomainGridFilter) => void;
  onQueryChange: (next: string) => void;
  onCreateRequest?: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter domains">
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={activeFilter === filter.value}
              onClick={() => onFilterChange(filter.value)}
              className={
                activeFilter === filter.value
                  ? "h-7 rounded-full border border-neutral-300 bg-neutral-100 px-2.5 text-[11px] font-medium text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                  : "h-7 rounded-full border border-transparent px-2.5 text-[11px] font-medium text-neutral-600 hover:border-neutral-200 hover:bg-neutral-50 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              }
            >
              {filter.label}
              <span className="ml-1 font-mono text-[10px] text-neutral-500">{counts[filter.value]}</span>
            </button>
          ))}
        </div>
        {onCreateRequest ? (
          <Button
            type="button"
            size="sm"
            onClick={onCreateRequest}
            className="h-8 rounded-md border border-neutral-950 bg-neutral-950 px-3 text-xs text-white hover:bg-neutral-800"
          >
            New domain
          </Button>
        ) : null}
      </div>

      <div className="relative w-full sm:w-64">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" aria-hidden />
        <Input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search Domains"
          className="h-8 rounded-full border-neutral-200 bg-white pl-8 text-xs shadow-none"
          aria-label="Search domains"
        />
      </div>
    </div>
  );
}

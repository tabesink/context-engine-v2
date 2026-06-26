"use client";

import * as React from "react";
import { Plus, Search } from "lucide-react";
import { RouteDomainSelectorRow } from "@/components/layout/route-page-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type DocumentLibrarySearchProps = {
  query: string;
  isAdmin: boolean;
  uploadDisabled: boolean;
  onQueryChange: (query: string) => void;
  onUpload: () => void;
};

type DocumentLibraryDomainBarProps = DocumentLibrarySearchProps & {
  domainBusy?: boolean;
  onDomainChange?: () => void;
};

type DocumentLibraryToolbarProps = DocumentLibraryDomainBarProps;

function useDebouncedSearch(query: string, onQueryChange: (query: string) => void) {
  const [searchInput, setSearchInput] = React.useState(query);

  React.useEffect(() => {
    if (searchInput === query) return;
    const syncTask = window.setTimeout(() => {
      setSearchInput(query);
    }, 0);
    return () => window.clearTimeout(syncTask);
  }, [query, searchInput]);

  React.useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (searchInput !== query) onQueryChange(searchInput);
    }, 280);
    return () => window.clearTimeout(timeout);
  }, [onQueryChange, query, searchInput]);

  return [searchInput, setSearchInput] as const;
}

export function DocumentLibraryHeaderActions({
  query,
  isAdmin,
  uploadDisabled,
  onQueryChange,
  onUpload,
}: DocumentLibrarySearchProps) {
  const [searchInput, setSearchInput] = useDebouncedSearch(query, onQueryChange);

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <div className="relative w-full min-w-56 max-w-xs sm:w-72">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400"
        />
        <Input
          aria-label="Search documents"
          className="h-9 rounded-full border-neutral-200 bg-white pl-9 text-sm shadow-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
          placeholder="Search"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
      </div>
      {isAdmin ? (
        <Button
          type="button"
          size="sm"
          disabled={uploadDisabled}
          className="h-9 rounded-full bg-neutral-950 px-4 text-white hover:bg-neutral-800"
          onClick={onUpload}
        >
          <Plus className="size-3.5" aria-hidden />
          New
        </Button>
      ) : null}
    </div>
  );
}

export function DocumentLibraryDomainBar({
  query,
  isAdmin,
  uploadDisabled,
  domainBusy = false,
  onQueryChange,
  onUpload,
  onDomainChange,
}: DocumentLibraryDomainBarProps) {
  return (
    <RouteDomainSelectorRow
      ariaLabel="Document library controls"
      domainBusy={domainBusy}
      onDomainChange={onDomainChange}
      trailing={
        <DocumentLibraryHeaderActions
          query={query}
          isAdmin={isAdmin}
          uploadDisabled={uploadDisabled}
          onQueryChange={onQueryChange}
          onUpload={onUpload}
        />
      }
    />
  );
}

/** @deprecated Prefer DocumentLibraryDomainBar in route layout. */
export function DocumentLibraryToolbar({
  query,
  isAdmin,
  uploadDisabled,
  domainBusy = false,
  onQueryChange,
  onUpload,
  onDomainChange,
}: DocumentLibraryToolbarProps) {
  return (
    <DocumentLibraryDomainBar
      query={query}
      isAdmin={isAdmin}
      uploadDisabled={uploadDisabled}
      domainBusy={domainBusy}
      onQueryChange={onQueryChange}
      onUpload={onUpload}
      onDomainChange={onDomainChange}
    />
  );
}

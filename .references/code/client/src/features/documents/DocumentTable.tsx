"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, FileText, MoreHorizontal, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DocumentStatusBadge } from "@/features/documents/DocumentStatusBadge";
import { formatBytes, formatModifiedDate } from "@/features/documents/document-formatters";
import { toDocumentLibraryRow } from "@/features/documents/document-library-row-adapter";
import type { DocumentTableRow, DocumentsPaginatedRequest } from "@/lib/api/documents";

export type DocumentLibraryStatusFilter = "all" | "ready" | "processing" | "failed";

const STATUS_FILTER_OPTIONS: Array<{ value: DocumentLibraryStatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "ready", label: "Ready" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed" },
];

const LIBRARY_TABLE_CLASS = "w-full min-w-[720px] table-fixed";
const LIBRARY_COLUMN_CLASS = {
  name: "px-0 py-4 align-middle",
  modified: "px-0 py-4 align-middle whitespace-nowrap font-mono text-xs text-neutral-600",
  size: "px-0 pr-3 py-4 align-middle text-right whitespace-nowrap font-mono text-xs tabular-nums text-neutral-600",
  status: "pl-3 py-4 align-middle",
} as const;
const LIBRARY_HEAD_CLASS = {
  name: "h-10 px-0 pb-2 align-bottom",
  modified: "h-10 px-0 pb-2 align-bottom whitespace-nowrap",
  size: "h-10 pr-3 pb-2 text-right align-bottom text-xs font-medium whitespace-nowrap text-neutral-500",
  status: "h-10 pl-3 pb-2 align-bottom text-xs font-medium text-neutral-500",
} as const;

function DocumentLibraryColumnGroup() {
  return (
    <colgroup>
      <col />
      <col style={{ width: "9rem" }} />
      <col style={{ width: "6.5rem" }} />
      <col style={{ width: "13rem" }} />
    </colgroup>
  );
}

type DocumentTableProps = {
  rows: DocumentTableRow[];
  loading: boolean;
  error: string | null;
  isAdmin: boolean;
  selectedDomainLabel?: string;
  previewedDocumentId?: string | null;
  sort: Pick<DocumentsPaginatedRequest, "sort_field" | "sort_direction">;
  statusFilter: DocumentLibraryStatusFilter;
  statusCounts: Record<string, number>;
  onSortChange: (sort: Pick<DocumentsPaginatedRequest, "sort_field" | "sort_direction">) => void;
  onStatusFilterChange: (filter: DocumentLibraryStatusFilter) => void;
  onRetry: (documentId: string) => void;
  onDeleteRow?: (documentId: string) => void;
  onPreview: (row: DocumentTableRow, triggerElement?: HTMLElement | null) => void;
};

export function DocumentLibraryTable({
  rows,
  loading,
  error,
  isAdmin,
  selectedDomainLabel,
  previewedDocumentId = null,
  sort,
  statusFilter,
  statusCounts,
  onSortChange,
  onStatusFilterChange,
  onRetry,
  onDeleteRow,
  onPreview,
}: DocumentTableProps) {
  const libraryRows = rows.map((row) =>
    toDocumentLibraryRow(row, {
      isAdmin,
      domainLabel: selectedDomainLabel,
    }),
  );
  const toggleSort = (field: DocumentsPaginatedRequest["sort_field"]) => {
    onSortChange({
      sort_field: field,
      sort_direction: sort.sort_field === field && sort.sort_direction === "desc" ? "asc" : "desc",
    });
  };

  const isInteractiveTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest("button, a, input, textarea, select, [role='checkbox']"));
  };

  if (loading) {
    return (
      <div className="overflow-x-auto">
          <Table aria-label="Document table" className={LIBRARY_TABLE_CLASS}>
            <DocumentLibraryColumnGroup />
            <CompactTableHeader
              sort={sort}
              statusFilter={statusFilter}
              statusCounts={statusCounts}
              onSortChange={toggleSort}
              onStatusFilterChange={onStatusFilterChange}
            />
            <TableBody>
              {Array.from({ length: 5 }).map((_, index) => (
                <TableRow key={index} className="border-neutral-100">
                  <TableCell className={LIBRARY_COLUMN_CLASS.name}>
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-4 w-4 rounded-sm" />
                      <Skeleton className="h-4 w-56" />
                    </div>
                  </TableCell>
                  <TableCell className={LIBRARY_COLUMN_CLASS.modified}>
                    <Skeleton className="h-3 w-16" />
                  </TableCell>
                  <TableCell className={LIBRARY_COLUMN_CLASS.size}>
                    <Skeleton className="ml-auto h-3 w-12" />
                  </TableCell>
                  <TableCell className={LIBRARY_COLUMN_CLASS.status}>
                    <div className="flex items-center justify-between gap-2">
                      <Skeleton className="h-6 w-28 rounded-md" />
                      <Skeleton className="h-8 w-8 shrink-0 rounded-md" />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
    );
  }

  if (error) {
    return (
      <div className="border-t border-neutral-100 py-4">
          <div className="rounded-lg border border-red-200 bg-white px-4 py-3">
            <p className="text-sm font-medium text-red-700">Could not load documents</p>
            <p className="mt-1 text-sm text-red-700">{error}</p>
          </div>
        </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="overflow-x-auto">
          <Table aria-label="Document table" className={LIBRARY_TABLE_CLASS}>
            <DocumentLibraryColumnGroup />
            <CompactTableHeader
              sort={sort}
              statusFilter={statusFilter}
              statusCounts={statusCounts}
              onSortChange={toggleSort}
              onStatusFilterChange={onStatusFilterChange}
            />
            <TableBody />
          </Table>
        </div>
    );
  }

  return (
    <div className="overflow-x-auto">
        <Table aria-label="Document table" className={LIBRARY_TABLE_CLASS}>
          <DocumentLibraryColumnGroup />
          <CompactTableHeader
            sort={sort}
            statusFilter={statusFilter}
            statusCounts={statusCounts}
            onSortChange={toggleSort}
            onStatusFilterChange={onStatusFilterChange}
          />
          <TableBody>
            {libraryRows.map((row) => {
            const isPreviewActive = previewedDocumentId === row.id;

            return (
              <TableRow
                key={row.id}
                tabIndex={row.canPreview ? 0 : undefined}
                aria-selected={isPreviewActive}
                className={`group border-b border-neutral-100 ${row.canPreview ? "cursor-pointer hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1" : ""} ${isPreviewActive ? "bg-neutral-50/70" : ""}`}
                onClick={(event) => {
                  if (isInteractiveTarget(event.target)) return;
                  if (!row.canPreview) return;
                  onPreview(row.source, event.currentTarget);
                }}
                onKeyDown={(event) => {
                  if (!row.canPreview) return;
                  if (isInteractiveTarget(event.target)) return;
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onPreview(row.source, event.currentTarget);
                }}
              >
                <TableCell className={LIBRARY_COLUMN_CLASS.name}>
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="size-4 shrink-0 text-neutral-400" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-neutral-950">
                        {row.name}
                      </p>
                    </div>
                  </div>
                </TableCell>
                <TableCell className={LIBRARY_COLUMN_CLASS.modified}>
                  {formatModifiedDate(row.modifiedAt)}
                </TableCell>
                <TableCell className={LIBRARY_COLUMN_CLASS.size}>
                  {formatBytes(row.sizeBytes)}
                </TableCell>
                <TableCell className={LIBRARY_COLUMN_CLASS.status}>
                  <div className="flex min-w-0 items-center justify-between gap-1.5">
                    <div className="min-w-0 flex-1">
                      <DocumentStatusBadge
                        className="max-w-full"
                        status={row.status}
                        label={row.statusLabel}
                        detail={row.statusDetail}
                        progress={row.progress}
                      />
                    </div>
                    <RowActionsMenu
                      rowName={row.name}
                      rowId={row.id}
                      canRetry={row.canRetry}
                      canDelete={row.canDelete}
                      onDeleteRow={onDeleteRow}
                      onRetry={onRetry}
                    />
                  </div>
                </TableCell>
              </TableRow>
            );
            })}
          </TableBody>
        </Table>
      </div>
  );
}

function RowActionsMenu({
  rowName,
  rowId,
  canRetry,
  canDelete,
  onDeleteRow,
  onRetry,
}: {
  rowName: string;
  rowId: string;
  canRetry: boolean;
  canDelete: boolean;
  onDeleteRow?: (documentId: string) => void;
  onRetry: (documentId: string) => void;
}) {
  if (!canRetry && !(canDelete && onDeleteRow)) {
    return null;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="h-8 w-8 shrink-0 rounded-md opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
          aria-label={`Actions for ${rowName}`}
          onClick={(event) => event.stopPropagation()}
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-40 rounded-md border-neutral-200 bg-white"
        onClick={(event) => event.stopPropagation()}
      >
        {canRetry ? (
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              onRetry(rowId);
            }}
          >
            <RotateCcw className="size-3.5" aria-hidden />
            Retry
          </DropdownMenuItem>
        ) : null}
        {canRetry && canDelete && onDeleteRow ? <DropdownMenuSeparator /> : null}
        {canDelete && onDeleteRow ? (
          <DropdownMenuItem
            variant="destructive"
            onSelect={(event) => {
              event.preventDefault();
              onDeleteRow(rowId);
            }}
          >
            <Trash2 className="size-3.5" aria-hidden />
            Delete
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SortButton({
  active,
  direction,
  ariaLabel,
  children,
  onClick,
}: {
  active: boolean;
  direction: DocumentsPaginatedRequest["sort_direction"];
  ariaLabel: string;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1 rounded-md px-0.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${active ? "text-neutral-950" : "text-neutral-500"} hover:text-neutral-950`}
      aria-label={ariaLabel}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {children}
      {!active ? <ArrowUpDown className="size-3" aria-hidden /> : null}
      {active && direction === "asc" ? <ArrowUp className="size-3" aria-hidden /> : null}
      {active && direction === "desc" ? <ArrowDown className="size-3" aria-hidden /> : null}
    </button>
  );
}

function CompactTableHeader({
  sort,
  statusFilter,
  statusCounts,
  onSortChange,
  onStatusFilterChange,
}: {
  sort: Pick<DocumentsPaginatedRequest, "sort_field" | "sort_direction">;
  statusFilter: DocumentLibraryStatusFilter;
  statusCounts: Record<string, number>;
  onSortChange: (field: DocumentsPaginatedRequest["sort_field"]) => void;
  onStatusFilterChange: (filter: DocumentLibraryStatusFilter) => void;
}) {
  return (
    <TableHeader>
      <TableRow className="border-b border-neutral-100 hover:bg-transparent">
        <TableHead className={LIBRARY_HEAD_CLASS.name}>
          <SortButton
            active={sort.sort_field === "file_path"}
            direction={sort.sort_direction}
            ariaLabel={
              sort.sort_field === "file_path"
                ? `Name sorted ${sort.sort_direction === "asc" ? "ascending" : "descending"}`
                : "Sort by Name"
            }
            onClick={() => onSortChange("file_path")}
          >
            Name
          </SortButton>
        </TableHead>
        <TableHead className={LIBRARY_HEAD_CLASS.modified}>
          <div className="flex items-center gap-1">
            <SortButton
              active={sort.sort_field === "updated_at"}
              direction={sort.sort_direction}
              ariaLabel={
                sort.sort_field === "updated_at"
                  ? `Modified sorted ${sort.sort_direction === "asc" ? "ascending" : "descending"}`
                  : "Sort by Modified"
              }
              onClick={() => onSortChange("updated_at")}
            >
              Modified
            </SortButton>
          </div>
        </TableHead>
        <TableHead className={LIBRARY_HEAD_CLASS.size}>Size</TableHead>
        <TableHead className={LIBRARY_HEAD_CLASS.status}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex max-w-full items-center gap-1 rounded-md px-0.5 text-xs font-medium text-neutral-500 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
                aria-label="Filter by status"
              >
                <span className="truncate">Status</span>
                <ChevronDown className="size-3 shrink-0" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40 rounded-md border-neutral-200 bg-white">
              <DropdownMenuRadioGroup
                value={statusFilter}
                onValueChange={(value) => onStatusFilterChange(value as DocumentLibraryStatusFilter)}
              >
                {STATUS_FILTER_OPTIONS.map((option) => {
                  const count = getFilterCount(option.value, statusCounts);
                  return (
                    <DropdownMenuRadioItem
                      key={option.value}
                      value={option.value}
                      className="text-sm text-neutral-700"
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span>{option.label}</span>
                        {typeof count === "number" ? (
                          <span className="font-mono text-[11px] text-neutral-500">{count}</span>
                        ) : null}
                      </span>
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

function getFilterCount(filter: DocumentLibraryStatusFilter, statusCounts: Record<string, number>) {
  if (filter === "all") {
    const countValues = Object.values(statusCounts);
    if (!countValues.length) return undefined;
    return countValues.reduce((total, value) => total + value, 0);
  }
  if (filter === "processing") {
    const hasUploaded = Object.hasOwn(statusCounts, "uploaded");
    const hasIndexing = Object.hasOwn(statusCounts, "indexing");
    if (!hasUploaded && !hasIndexing) return undefined;
    return (statusCounts.uploaded ?? 0) + (statusCounts.indexing ?? 0);
  }
  return Object.hasOwn(statusCounts, filter) ? statusCounts[filter] : undefined;
}

export const DocumentTable = DocumentLibraryTable;

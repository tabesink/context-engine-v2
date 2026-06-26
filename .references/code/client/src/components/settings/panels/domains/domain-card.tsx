"use client";

import { Button } from "@/components/ui/button";

import { managementStateLabel, primaryActionLabel } from "./domain-presentation";
import { DomainStatusBadge } from "./domain-status-badge";
import type { DomainGridItem, DomainPresentation } from "./types";

type DomainAction = "up" | "down" | "applyProviderConfig" | "delete";

const textButtonClassName = "h-8 rounded-md px-3 text-sm shadow-none";
const destructiveButtonClassName =
  "h-8 rounded-md border border-red-300 px-3 text-sm text-red-700 shadow-none hover:bg-red-50 hover:text-red-800";

export function DomainCard({
  item,
  presentation,
  busyAction,
  onAction,
  onDeleteRequest,
}: {
  item: DomainGridItem;
  presentation: DomainPresentation;
  busyAction: DomainAction | null;
  onAction: (domainId: string, action: Exclude<DomainAction, "delete">) => void;
  onDeleteRequest: (domainId: string) => void;
}) {
  const actionLabel = primaryActionLabel(presentation.primaryAction);
  const canRunAction = presentation.canOpenOperations && item.managementState !== "db_only";

  return (
    <article className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium text-neutral-900">{item.displayName || item.id}</p>
          <p className="font-mono text-[11px] text-neutral-500">
            Domain ID: {item.id} · Port: {item.hostPort ?? "n/a"}
          </p>
        </div>
        <DomainStatusBadge presentation={presentation} />
      </div>

      <div className="mt-2 space-y-2 border-t border-neutral-100 pt-2">
        <p className="font-mono text-[11px] text-neutral-500">
          Source: {managementStateLabel(item.managementState)}
          {item.lifecycleState ? ` · lifecycle:${item.lifecycleState}` : ""}
          {item.manifestStatus ? ` · manifest:${item.manifestStatus}` : ""}
        </p>
        {item.reachabilityReason ? (
          <p className="font-mono text-[11px] text-neutral-500">Reachability: {item.reachabilityReason}</p>
        ) : null}
        {item.unavailableReason ? <p className="text-[11px] leading-4 text-orange-700">{item.unavailableReason}</p> : null}
        <p className="font-mono text-[11px] text-neutral-500">
          Embedding:{" "}
          {item.embeddingModel
            ? `${item.embeddingModel}${item.embeddingDimensions ? ` · ${item.embeddingDimensions} dims` : ""} · locked`
            : "Legacy / unknown"}
        </p>
        <p className="text-[11px] leading-4 text-neutral-600">{presentation.detail}</p>
      </div>

      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {item.canApplyProviderConfig ? (
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(busyAction) || !canRunAction}
            onClick={() => onAction(item.id, "applyProviderConfig")}
            className={textButtonClassName}
          >
            {busyAction === "applyProviderConfig" ? "Applying..." : "Apply config"}
          </Button>
        ) : null}
        {presentation.primaryAction === "stop" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(busyAction) || !canRunAction}
            onClick={() => onAction(item.id, "down")}
            className={textButtonClassName}
          >
            {busyAction === "down" ? "Stopping..." : "Stop"}
          </Button>
        ) : presentation.primaryAction === "start" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(busyAction) || !canRunAction}
            onClick={() => onAction(item.id, "up")}
            className={textButtonClassName}
          >
            {busyAction === "up" ? "Starting..." : "Start"}
          </Button>
        ) : actionLabel ? (
          <Button size="sm" variant="outline" disabled className={textButtonClassName}>
            {actionLabel}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          disabled={Boolean(busyAction) || !presentation.canDelete}
          onClick={() => onDeleteRequest(item.id)}
          className={destructiveButtonClassName}
        >
          Delete
        </Button>
      </div>
    </article>
  );
}

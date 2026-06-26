"use client";

import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { DocumentLibraryStatus } from "@/features/documents/document-library.types";

type DocumentStatusBadgeProps = {
  status: DocumentLibraryStatus;
  label: string;
  detail?: string | null;
  progress?: number | null;
  className?: string;
};

const STATE_CLASSES: Record<DocumentLibraryStatus, { dot: string; text: string }> = {
  ready: { dot: "bg-emerald-500", text: "text-emerald-700" },
  processing: { dot: "bg-blue-500", text: "text-blue-700" },
  queued: { dot: "bg-orange-500", text: "text-orange-700" },
  failed: { dot: "bg-red-500", text: "text-red-700" },
  canceled: { dot: "bg-neutral-400", text: "text-neutral-600" },
  idle: { dot: "bg-neutral-400", text: "text-neutral-600" },
};

function BadgeContent({
  status,
  label,
  progress,
}: Pick<DocumentStatusBadgeProps, "status" | "label" | "progress">) {
  const state = STATE_CLASSES[status];
  const hasProgress = typeof progress === "number" && Number.isFinite(progress) && progress >= 0 && progress <= 100;

  return (
    <span className="inline-flex min-w-0 flex-col gap-1">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", state.dot)} />
        <span className={cn("truncate", state.text)}>{label}</span>
      </span>
      {hasProgress ? (
        <Progress
          aria-label={`${label}: ${Math.round(progress)}% complete`}
          className="h-1 w-20 bg-neutral-100 [&>div]:bg-blue-500"
          value={progress}
        />
      ) : null}
    </span>
  );
}

export function DocumentStatusBadge({ status, label, detail, progress, className }: DocumentStatusBadgeProps) {
  return (
    <Badge
      className={cn(
        "h-auto max-w-full rounded-md border-neutral-200 bg-white px-2 py-1 text-xs font-medium shadow-none",
        className,
      )}
      variant="outline"
      aria-label={detail ? `${label}. ${detail}` : label}
    >
      <BadgeContent status={status} label={label} progress={progress} />
    </Badge>
  );
}

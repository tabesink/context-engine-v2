"use client";

import { Badge } from "@/components/ui/badge";

import type { DomainPresentation } from "./types";

const statusBadgeClassName = "rounded-md border border-neutral-200 bg-white text-[11px] font-medium";

const toneClassNames: Record<DomainPresentation["tone"], string> = {
  running: "text-blue-700",
  attention: "text-orange-700",
  danger: "text-red-700",
  neutral: "text-neutral-700",
};

const dotClassNames: Record<DomainPresentation["tone"], string> = {
  running: "bg-blue-600",
  attention: "bg-orange-500",
  danger: "bg-red-600",
  neutral: "bg-neutral-400",
};

export function DomainStatusBadge({ presentation }: { presentation: DomainPresentation }) {
  return (
    <Badge className={`${statusBadgeClassName} ${toneClassNames[presentation.tone]}`}>
      <span className={`mr-1 inline-block size-1.5 rounded-full ${dotClassNames[presentation.tone]}`} aria-hidden />
      {presentation.label}
    </Badge>
  );
}

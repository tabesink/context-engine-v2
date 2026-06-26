"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AppSideRail } from "@/components/layout/AppSideRail";
import { cn } from "@/lib/utils";

type AppPageFrameProps = {
  children: ReactNode;
  contentClassName?: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  title?: ReactNode;
  titleAction?: ReactNode;
};

export function AppPageFrame({
  children,
  contentClassName,
  description,
  eyebrow,
  title,
  titleAction,
}: AppPageFrameProps) {
  const pathname = usePathname();
  const showRail = !pathname.startsWith("/settings");
  const hasHeader = Boolean(eyebrow || title || description || titleAction);

  return (
    <section className="flex min-h-screen flex-1 bg-background p-3 sm:p-4 lg:p-5">
      <div className="relative flex h-[calc(100vh-1.5rem)] min-h-[520px] w-full overflow-hidden rounded-lg border border-border bg-background sm:h-[calc(100vh-2rem)] lg:h-[calc(100vh-2.5rem)]">
        {showRail ? <AppSideRail /> : null}
        <div className={cn("flex h-full min-w-0 flex-1 flex-col", contentClassName)}>
          {hasHeader ? (
            <header className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-border bg-background px-5 py-4 sm:px-6">
              <div className="min-w-0">
                {eyebrow ? (
                  <p className="mb-1 font-mono text-xs text-muted-foreground">{eyebrow}</p>
                ) : null}
                {title ? (
                  <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
                ) : null}
                {description ? (
                  <p className="mt-1 text-sm text-muted-foreground">{description}</p>
                ) : null}
              </div>
              {titleAction ? <div className="shrink-0">{titleAction}</div> : null}
            </header>
          ) : null}
          <div className="min-h-0 flex-1">{children}</div>
        </div>
      </div>
    </section>
  );
}

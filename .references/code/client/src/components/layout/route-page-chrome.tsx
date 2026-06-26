import type { ReactNode } from "react";
import { LightRagDomainSelector } from "@/components/lightrag/LightRagDomainSelector";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Canonical route body from AppPageFrame children downward. */
export const ROUTE_PAGE_MAIN_CLASS = "flex h-full min-h-0 bg-white";
export const ROUTE_PAGE_SECTION_SCROLL_CLASS =
  "flex min-h-0 min-w-0 flex-1 flex-col overflow-auto pb-6";
export const ROUTE_PAGE_SECTION_FILL_CLASS =
  "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden";
export const ROUTE_PAGE_CONTENT_SCROLL_CLASS = "min-h-0 flex-1 bg-white px-6";
export const ROUTE_PAGE_CONTENT_FILL_CLASS = "min-h-0 flex-1 overflow-hidden bg-white px-6 pb-6";

/** Top padding from a side-panel card top to align controls with RouteDomainSelectorRow. */
export const SIDE_PANEL_TOGGLE_ROW_CLASS =
  "flex shrink-0 items-center min-h-9 px-2 pt-3";

/** Canonical route header spacing; shrink-0 prevents flex-column compression drift. */
export const ROUTE_PAGE_HEADER_SECTION_CLASS = "shrink-0 px-6 pt-6";

type RoutePageTitleProps = {
  id: string;
  title: string;
};

export function RoutePageTitle({ id, title }: RoutePageTitleProps) {
  return (
    <div className="mb-6">
      <h1 id={id} className="text-[22px] font-medium leading-7 tracking-[-0.01em] text-neutral-950">
        {title}
      </h1>
    </div>
  );
}

type RouteDomainSelectorRowProps = {
  ariaLabel: string;
  domainBusy?: boolean;
  onDomainChange?: (domainId: string) => void;
  trailing?: ReactNode;
};

export function RouteDomainSelectorRow({
  ariaLabel,
  domainBusy = false,
  onDomainChange,
  trailing,
}: RouteDomainSelectorRowProps) {
  return (
    <div
      className="mb-5 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2"
      role="region"
      aria-label={ariaLabel}
    >
      <div className="flex flex-wrap items-center gap-2">
        {domainBusy ? (
          <Badge variant="outline" className="gap-1.5 border-neutral-200 text-neutral-600">
            <span className="size-1.5 rounded-full bg-blue-500" aria-hidden />
            processing
          </Badge>
        ) : null}
        <LightRagDomainSelector compact onDomainChange={onDomainChange} />
      </div>
      {trailing}
    </div>
  );
}

type RoutePageHeaderSectionProps = {
  headingId: string;
  title: string;
  controlsAriaLabel: string;
  className?: string;
  domainBusy?: boolean;
  onDomainChange?: (domainId: string) => void;
  trailing?: ReactNode;
};

/** Shared page header: title + domain selector row with canonical padding. */
export function RoutePageHeaderSection({
  headingId,
  title,
  controlsAriaLabel,
  className,
  domainBusy,
  onDomainChange,
  trailing,
}: RoutePageHeaderSectionProps) {
  return (
    <section className={cn(ROUTE_PAGE_HEADER_SECTION_CLASS, className)} aria-labelledby={headingId}>
      <RoutePageTitle id={headingId} title={title} />
      <RouteDomainSelectorRow
        ariaLabel={controlsAriaLabel}
        domainBusy={domainBusy}
        onDomainChange={onDomainChange}
        trailing={trailing}
      />
    </section>
  );
}

type RoutePageShellProps = {
  headingId: string;
  title: string;
  controlsAriaLabel: string;
  className?: string;
  contentClassName?: string;
  contentLayout?: "scroll" | "fill";
  domainBusy?: boolean;
  onDomainChange?: (domainId: string) => void;
  trailing?: ReactNode;
  children: ReactNode;
  /** Siblings rendered inside main after the scroll/fill section (dialogs, preview panels). */
  after?: ReactNode;
};

/** Shared route shell: main > section > header + content. Used by Library, Knowledge graph, etc. */
export function RoutePageShell({
  headingId,
  title,
  controlsAriaLabel,
  className,
  contentClassName,
  contentLayout = "scroll",
  domainBusy,
  onDomainChange,
  trailing,
  children,
  after,
}: RoutePageShellProps) {
  const fill = contentLayout === "fill";

  return (
    <main className={ROUTE_PAGE_MAIN_CLASS}>
      <section
        className={cn(fill ? ROUTE_PAGE_SECTION_FILL_CLASS : ROUTE_PAGE_SECTION_SCROLL_CLASS, className)}
        aria-labelledby={headingId}
      >
        <RoutePageHeaderSection
          headingId={headingId}
          title={title}
          controlsAriaLabel={controlsAriaLabel}
          domainBusy={domainBusy}
          onDomainChange={onDomainChange}
          trailing={trailing}
        />
        <div
          className={cn(
            fill ? ROUTE_PAGE_CONTENT_FILL_CLASS : ROUTE_PAGE_CONTENT_SCROLL_CLASS,
            contentClassName,
          )}
        >
          {children}
        </div>
      </section>
      {after}
    </main>
  );
}

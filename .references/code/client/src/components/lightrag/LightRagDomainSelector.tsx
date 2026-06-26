"use client";

import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useLightRagDomainStore } from "@/stores/lightrag-domain-store";

type LightRagDomainSelectorProps = {
  className?: string;
  compact?: boolean;
  surface?: "default" | "toolbar";
  onDomainChange?: (domainId: string) => void;
};

function domainLabel(domain: { workspace?: string | null; domain_id: string }) {
  return domain.workspace || domain.domain_id;
}

export function LightRagDomainSelector({
  className,
  compact = false,
  surface = "default",
  onDomainChange,
}: LightRagDomainSelectorProps) {
  const [open, setOpen] = React.useState(false);
  const domains = useLightRagDomainStore((state) => state.domains);
  const selectedDomain = useLightRagDomainStore((state) => state.selectedDomain);
  const selectedDomainId = useLightRagDomainStore((state) => state.selectedDomainId);
  const status = useLightRagDomainStore((state) => state.status);
  const setSelectedDomainId = useLightRagDomainStore((state) => state.setSelectedDomainId);
  const disabled = status === "loading" || domains.length === 0;

  const handleSelect = (domainId: string) => {
    setSelectedDomainId(domainId);
    onDomainChange?.(domainId);
    setOpen(false);
  };

  const showPlaceholder = !selectedDomain || domains.length === 0 || status === "error";
  const triggerText =
    status === "loading" ? "Loading..." : showPlaceholder ? "Select..." : domainLabel(selectedDomain);
  const labelClassName =
    surface === "toolbar"
      ? "shrink-0 text-[11px] font-medium tracking-wide text-neutral-500"
      : "shrink-0 text-xs text-neutral-500";
  const triggerClassName =
    surface === "toolbar"
      ? "inline-flex h-8 w-fit min-w-20 shrink-0 gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 text-xs font-normal text-neutral-700 shadow-none hover:bg-neutral-50 hover:text-neutral-900 focus-visible:border-neutral-300 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
      : "inline-flex h-8 w-fit min-w-16 shrink-0 gap-1 rounded-none border-0 border-b border-neutral-400 bg-white px-1 text-xs font-normal text-neutral-950 shadow-none hover:bg-white hover:text-neutral-950 focus-visible:border-b focus-visible:border-neutral-500 focus-visible:ring-0";
  const popoverClassName =
    surface === "toolbar"
      ? "rounded-md border border-neutral-200 bg-white p-0"
      : "rounded-none p-0";

  return (
    <div className={cn("inline-flex items-center gap-2", className)}>
      <label id="lightrag-domain-selector-label" htmlFor="lightrag-domain-selector" className={labelClassName}>
        Domain ID
      </label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id="lightrag-domain-selector"
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-labelledby="lightrag-domain-selector-label"
            disabled={disabled}
            className={cn(
              compact ? "max-w-32" : "max-w-44",
              triggerClassName,
              showPlaceholder && status !== "loading" && "text-neutral-400",
            )}
          >
            <span className="truncate">{triggerText}</span>
            <ChevronsUpDown className="size-3 shrink-0 text-neutral-400" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className={cn(compact ? "w-56" : "w-64", popoverClassName)}>
          <Command shouldFilter={false}>
            <CommandList>
              <CommandEmpty className="py-4 text-xs">No domains available.</CommandEmpty>
              <CommandGroup>
                {domains.map((domain) => (
                  <CommandItem
                    key={domain.domain_id}
                    value={`${domainLabel(domain)} ${domain.domain_id}`}
                    className="text-xs"
                    onSelect={() => handleSelect(domain.domain_id)}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="size-1.5 shrink-0 rounded-full bg-green-500" aria-hidden="true" />
                      <span className="truncate">{domainLabel(domain)}</span>
                      <span className="truncate font-mono text-[10px] text-neutral-500">{domain.domain_id}</span>
                    </span>
                    <Check
                      className={cn("size-3 shrink-0", selectedDomainId === domain.domain_id ? "opacity-100" : "opacity-0")}
                      aria-hidden="true"
                    />
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

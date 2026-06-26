"use client";

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { LightRagDomain } from "@/types/chat";

type RetrievalSettingsPopoverProps = {
  lightragDomains: LightRagDomain[];
  selectedDomainId: string | null;
  onDomainChange: (domainId: string) => void;
};

export function RetrievalSettingsPopover({
  lightragDomains,
  selectedDomainId,
  onDomainChange,
}: RetrievalSettingsPopoverProps) {
  const selectableDomains = lightragDomains.filter((domain) => domain.available !== false);

  return (
    <div className="space-y-2.5">
      <div>
        <h2 className="text-sm font-medium text-foreground">Domain</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Choose which deployed LightRAG Domain to query. Retrieval policy is owned by the server.
        </p>
      </div>

      <DomainSelect
        domains={selectableDomains}
        selectedDomainId={selectedDomainId}
        onChange={onDomainChange}
      />

      <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs leading-5 text-muted-foreground">
        Domain retrieval policy is server-owned and read-only in chat.
      </div>
    </div>
  );
}

type DomainSelectProps = {
  domains: LightRagDomain[];
  selectedDomainId: string | null;
  onChange: (domainId: string) => void;
};

function DomainSelect({ domains, selectedDomainId, onChange }: DomainSelectProps) {
  if (domains.length === 0) {
    return (
      <div className="space-y-1.5">
        <FieldLabel label="LightRAG Domain" />
        <div className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
          No deployed LightRAG Domains are available.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <FieldLabel label="LightRAG Domain" />
      <Select value={selectedDomainId ?? undefined} onValueChange={onChange}>
        <SelectTrigger aria-label="LightRAG Domain" className="h-9 w-full rounded-md border-border bg-background shadow-none">
          <SelectValue placeholder="Choose a deployed LightRAG Domain" />
        </SelectTrigger>
        <SelectContent className="rounded-lg border-border shadow-none">
          {domains.map((domain) => (
            <SelectItem key={domain.domain_id} value={domain.domain_id}>
              {domain.workspace}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type FieldLabelProps = {
  label: string;
};

function FieldLabel({ label }: FieldLabelProps) {
  return (
    <Label className="text-xs text-foreground">
      {label}
    </Label>
  );
}


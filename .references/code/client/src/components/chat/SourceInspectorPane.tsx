"use client";

import {
  FigureCard,
  TableCard,
  assetCardFromWorkspaceAsset,
  splitAssetCards,
} from "@/components/chat/AssetCards";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { SourceNavigatorState } from "@/types/chat";

const DATA_IMAGE_MARKDOWN_PATTERN = /!\[[^\]]*\]\(\s*data:image\/[^)]+\)/gi;

type SourceInspectorPaneProps = {
  sourceNavigator: SourceNavigatorState;
};

export function SourceInspectorPane({ sourceNavigator }: SourceInspectorPaneProps) {
  if (sourceNavigator.loading) {
    return (
      <SourceStateBlock
        title="Loading source context"
        description="Loading source context..."
      />
    );
  }
  if (sourceNavigator.error) {
    return (
      <SourceStateBlock
        title="Source context is unavailable"
        description={sourceNavigator.error}
        tone="error"
      />
    );
  }
  if (!sourceNavigator.context) {
    return (
      <SourceStateBlock
        title="No source selected"
        description="Select a context row to inspect document, section, page, chunk, or asset detail."
      />
    );
  }

  const context = sourceNavigator.context;
  const displayText = sanitizeInspectorText(context.text);
  const assetCards = (context.assets ?? []).map(assetCardFromWorkspaceAsset);
  const { primaryFigure, secondaryFigures, tables, others } = splitAssetCards(assetCards);
  const badges = [
    context.kind,
    context.page_number ? `Page ${context.page_number}` : null,
    context.page_start && !context.page_number
      ? context.page_end && context.page_end !== context.page_start
        ? `Pages ${context.page_start}-${context.page_end}`
        : `Page ${context.page_start}`
      : null,
    context.chunk_id ? `Chunk ${context.chunk_id}` : null,
    context.asset_id ? `Asset ${context.asset_id}` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-4 py-5">
      <section className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {badges.map((badge) => (
            <Badge
              key={badge}
              variant="muted"
              className="rounded-md border-transparent px-2 py-0.5 font-mono text-[11px] font-normal"
            >
              {badge}
            </Badge>
          ))}
        </div>
        <div>
          <h3 className="text-sm font-medium tracking-tight text-foreground">{context.title}</h3>
        </div>
      </section>

      <Card className="gap-0 rounded-lg border-border bg-background py-0 shadow-none">
        <CardContent className="px-3 py-3">
          {displayText ? (
            <p className="whitespace-pre-wrap text-xs leading-5 text-foreground">{displayText}</p>
          ) : (
            <p className="text-xs leading-5 text-muted-foreground">
              No source text is available for this selection.
            </p>
          )}
        </CardContent>
      </Card>

      {primaryFigure ? (
        <section className="space-y-2">
          <h4 className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Figures
          </h4>
          <FigureCard asset={primaryFigure} density="spacious" />
          {secondaryFigures.map((asset) => (
            <FigureCard key={asset.id} asset={asset} density="compact" />
          ))}
        </section>
      ) : null}

      {tables.length > 0 ? (
        <section className="space-y-2">
          <h4 className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Tables
          </h4>
          <div className="space-y-2">
            {tables.map((asset) => (
              <TableCard key={asset.id} asset={asset} density="compact" />
            ))}
          </div>
        </section>
      ) : null}

      {!primaryFigure && tables.length === 0 && others.length > 0 ? (
        <section className="space-y-2">
          <h4 className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Assets
          </h4>
          <div className="space-y-2">
            {others.map((asset) => (
              <TableCard key={asset.id} asset={asset} density="compact" />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function SourceStateBlock({
  title,
  description,
  tone,
}: {
  title: string;
  description: string;
  tone?: "error";
}) {
  return (
    <section className="py-5">
      <p className="text-xs font-medium tracking-tight text-foreground">{title}</p>
      <p className={cn("mt-1 text-xs leading-5 text-muted-foreground", tone === "error" && "text-destructive")}>
        {description}
      </p>
    </section>
  );
}

function sanitizeInspectorText(text: string | null | undefined): string {
  if (!text) {
    return "";
  }
  return text.replace(DATA_IMAGE_MARKDOWN_PATTERN, "").replace(/\n{3,}/g, "\n\n").trim();
}

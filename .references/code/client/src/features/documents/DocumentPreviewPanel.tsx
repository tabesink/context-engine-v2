"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DocumentTableRow } from "@/lib/api/documents";
import { DocumentPdfPreview } from "@/features/documents/DocumentPdfPreview";

type DocumentPreviewPanelProps = {
  open: boolean;
  document: DocumentTableRow | null;
  onOpenChange: (open: boolean) => void;
};

export function DocumentPreviewPanel({ open, document, onOpenChange }: DocumentPreviewPanelProps) {
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();
  }, [open, document?.id]);

  if (!open || !document) return null;

  const panelContent = (
    <div className="flex h-full min-h-0 w-full flex-col bg-white">
      <div className="min-h-0 flex-1 bg-white p-3 pt-12">
        <DocumentPdfPreview documentId={document.id} filename={document.filename} />
      </div>
    </div>
  );

  return (
    <>
      <aside
        aria-label="Document preview panel"
        className="relative hidden shrink-0 border-l border-neutral-200 lg:flex"
        style={{ width: "50%" }}
      >
        <Button
          ref={closeButtonRef}
          type="button"
          size="icon-sm"
          variant="ghost"
          onClick={() => onOpenChange(false)}
          aria-label="Close PDF preview panel"
          className="absolute right-2 top-2 z-20 rounded-md border-0 shadow-none"
        >
          <X className="size-4" aria-hidden />
        </Button>
        {panelContent}
      </aside>
      <div className="fixed inset-0 z-50 bg-black/20 lg:hidden" onClick={() => onOpenChange(false)}>
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Document preview panel"
          className="ml-auto flex h-full w-[min(100vw,560px)] border-l border-neutral-200 bg-white"
          onClick={(event) => event.stopPropagation()}
        >
          <Button
            ref={closeButtonRef}
            type="button"
            size="icon-sm"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            aria-label="Close PDF preview panel"
            className="absolute right-2 top-2 z-20 rounded-md border-0 shadow-none"
          >
            <X className="size-4" aria-hidden />
          </Button>
          {panelContent}
        </aside>
      </div>
    </>
  );
}

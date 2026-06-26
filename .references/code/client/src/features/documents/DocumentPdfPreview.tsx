"use client";

import * as React from "react";
import { fetchDocumentPreviewBlob } from "@/lib/api/documents";
import { errorMessage as getErrorMessage } from "@/lib/utils";

type DocumentPdfPreviewProps = {
  documentId: string;
  filename: string;
};

export function DocumentPdfPreview({ documentId, filename }: DocumentPdfPreviewProps) {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
  const [unavailable, setUnavailable] = React.useState(false);
  const [unsupported, setUnsupported] = React.useState(false);

  React.useEffect(() => {
    const controller = new AbortController();
    let nextUrl: string | null = null;
    let cancelled = false;
    const resetTask = window.setTimeout(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);
      setUnavailable(false);
      setUnsupported(false);
      setBlobUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
    }, 0);

    void fetchDocumentPreviewBlob(documentId, { signal: controller.signal })
      .then((blob) => {
        if (cancelled) return;
        if (blob.size === 0) {
          setUnavailable(true);
          setLoading(false);
          return;
        }
        if (blob.type && !blob.type.toLowerCase().includes("pdf")) {
          setUnsupported(true);
          setLoading(false);
          return;
        }
        nextUrl = URL.createObjectURL(blob);
        setBlobUrl(nextUrl);
        setLoading(false);
      })
      .catch((nextError) => {
        if (cancelled) return;
        setError(getErrorMessage(nextError, "Failed to load PDF preview"));
        setLoading(false);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(resetTask);
      controller.abort();
      if (nextUrl) URL.revokeObjectURL(nextUrl);
    };
  }, [documentId]);

  if (loading) {
    return <p className="text-sm text-neutral-600">Loading PDF preview...</p>;
  }
  if (error) {
    return <p className="text-sm text-red-700">{error}</p>;
  }
  if (unsupported) {
    return <p className="text-sm text-neutral-700">Preview is unsupported for this file type.</p>;
  }
  if (unavailable) {
    return <p className="text-sm text-neutral-600">Preview is not available for this document yet.</p>;
  }
  if (!blobUrl) {
    return <p className="text-sm text-neutral-600">Preview is not available for this document yet.</p>;
  }

  return (
    <object
      data={blobUrl}
      type="application/pdf"
      title={`Source PDF preview for ${filename}`}
      className="h-full w-full rounded-md border border-neutral-200 bg-white"
      aria-label={`Source PDF preview for ${filename}`}
    >
      <p className="p-3 text-sm text-neutral-600">
        This browser cannot display inline PDF previews.
      </p>
    </object>
  );
}

import type { PdfHighlight, PdfJsHighlightShape, PdfRect } from "@/features/documents/pdf/contracts";

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isValidPdfRect(rect: PdfRect | null | undefined): rect is PdfRect {
  if (!rect) return false;
  return (
    isFiniteNumber(rect.x1) &&
    isFiniteNumber(rect.y1) &&
    isFiniteNumber(rect.x2) &&
    isFiniteNumber(rect.y2) &&
    isFiniteNumber(rect.width) &&
    isFiniteNumber(rect.height) &&
    rect.width >= 0 &&
    rect.height >= 0
  );
}

export function isValidPdfHighlight(highlight: PdfHighlight | null | undefined): highlight is PdfHighlight {
  if (!highlight) return false;
  if (!highlight.id.trim()) return false;
  if (!highlight.source.documentId.trim()) return false;
  if (!Number.isInteger(highlight.pageNumber) || highlight.pageNumber < 1) return false;
  if (highlight.coordinateSpace !== "pdf") return false;
  if (!isValidPdfRect(highlight.boundingRect)) return false;
  if (!Array.isArray(highlight.rects) || highlight.rects.length === 0) return false;
  return highlight.rects.every((rect) => isValidPdfRect(rect));
}

/**
 * Only adapter boundary that translates app-owned highlight data into
 * viewer-library shape. Returned values must never be persisted.
 */
export function toPdfJsHighlight(highlight: PdfHighlight): PdfJsHighlightShape | null {
  if (!isValidPdfHighlight(highlight)) return null;

  return {
    id: highlight.id,
    content: {
      text: highlight.quote ?? "",
    },
    comment: highlight.note
      ? {
          text: highlight.note,
          emoji: "note",
        }
      : undefined,
    position: {
      pageNumber: highlight.pageNumber,
      boundingRect: highlight.boundingRect,
      rects: highlight.rects,
      usePdfCoordinates: true,
    },
  };
}

export function toPdfJsHighlights(highlights: PdfHighlight[]): PdfJsHighlightShape[] {
  return highlights.map((highlight) => toPdfJsHighlight(highlight)).filter((highlight) => highlight !== null);
}

export function findActivePdfHighlightById(
  highlights: PdfHighlight[],
  activeHighlightId: string | null | undefined,
): PdfHighlight | null {
  if (!activeHighlightId) return null;
  return highlights.find((highlight) => highlight.id === activeHighlightId) ?? null;
}

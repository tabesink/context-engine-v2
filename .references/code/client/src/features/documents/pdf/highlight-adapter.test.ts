import { describe, expect, it } from "vitest";

import type { PdfHighlight } from "@/features/documents/pdf/contracts";
import {
  findActivePdfHighlightById,
  isValidPdfHighlight,
  toPdfJsHighlight,
  toPdfJsHighlights,
} from "@/features/documents/pdf/highlight-adapter";

function createHighlight(overrides: Partial<PdfHighlight> = {}): PdfHighlight {
  return {
    id: "hl-1",
    source: {
      documentId: "doc-1",
      chunkId: "chunk-1",
      referenceId: "ref-1",
    },
    pageNumber: 2,
    rects: [
      {
        x1: 10,
        y1: 12,
        x2: 40,
        y2: 30,
        width: 30,
        height: 18,
      },
    ],
    boundingRect: {
      x1: 10,
      y1: 12,
      x2: 40,
      y2: 30,
      width: 30,
      height: 18,
    },
    quote: "Quoted text",
    note: "Operator annotation",
    coordinateSpace: "pdf",
    ...overrides,
  };
}

describe("isValidPdfHighlight", () => {
  it("accepts app-owned one-based PDF-space highlights", () => {
    expect(isValidPdfHighlight(createHighlight())).toBe(true);
  });

  it("rejects highlights with missing or invalid coordinates", () => {
    expect(
      isValidPdfHighlight(
        createHighlight({
          rects: [
            {
              x1: 10,
              y1: 12,
              x2: 40,
              y2: 30,
              width: -1,
              height: 18,
            },
          ],
        }),
      ),
    ).toBe(false);
    expect(
      isValidPdfHighlight(
        createHighlight({
          pageNumber: 0,
        }),
      ),
    ).toBe(false);
  });
});

describe("toPdfJsHighlight", () => {
  it("maps app-owned highlights into PDF.js-facing adapter shape", () => {
    const mapped = toPdfJsHighlight(createHighlight());
    expect(mapped).toMatchObject({
      id: "hl-1",
      content: {
        text: "Quoted text",
      },
      comment: {
        text: "Operator annotation",
      },
      position: {
        pageNumber: 2,
        usePdfCoordinates: true,
      },
    });
  });

  it("returns null for unsupported highlights", () => {
    const mapped = toPdfJsHighlight(
      createHighlight({
        coordinateSpace: "pdf",
        rects: [],
      }),
    );
    expect(mapped).toBeNull();
  });
});

describe("toPdfJsHighlights", () => {
  it("filters out invalid highlights instead of inventing coordinates", () => {
    const mapped = toPdfJsHighlights([
      createHighlight({ id: "hl-1" }),
      createHighlight({
        id: "hl-invalid",
        rects: [],
      }),
      createHighlight({ id: "hl-2" }),
    ]);
    expect(mapped.map((item) => item.id)).toEqual(["hl-1", "hl-2"]);
  });
});

describe("findActivePdfHighlightById", () => {
  it("looks up active highlight using app-owned highlight IDs", () => {
    const highlights = [
      createHighlight({ id: "hl-1" }),
      createHighlight({ id: "hl-2", source: { documentId: "doc-1", chunkId: "chunk-2" } }),
    ];

    expect(findActivePdfHighlightById(highlights, "hl-2")?.source.chunkId).toBe("chunk-2");
    expect(findActivePdfHighlightById(highlights, "missing")).toBeNull();
    expect(findActivePdfHighlightById(highlights, null)).toBeNull();
  });
});

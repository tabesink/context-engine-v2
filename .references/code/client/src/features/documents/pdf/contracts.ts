export type PdfRect = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  height: number;
};

export type PdfHighlightSource = {
  documentId: string;
  chunkId?: string;
  referenceId?: string;
};

export type PdfHighlight = {
  id: string;
  source: PdfHighlightSource;
  pageNumber: number;
  rects: PdfRect[];
  boundingRect: PdfRect;
  quote?: string;
  note?: string;
  coordinateSpace: "pdf";
};

export type PdfJsHighlightShape = {
  id: string;
  content: {
    text: string;
  };
  comment?: {
    text: string;
    emoji: string;
  };
  position: {
    pageNumber: number;
    boundingRect: PdfRect;
    rects: PdfRect[];
    usePdfCoordinates: true;
  };
};

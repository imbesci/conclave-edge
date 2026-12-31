import type { ScannedLine } from "@/lib/api";
import type { PdfJsModule } from "@/lib/files/viewer-preload";
import type { PDFDocumentProxy } from "pdfjs-dist";

export type PdfJs = PdfJsModule;

export type PdfQuote = { quote: string; page?: number | null; active?: boolean };
export type PdfSelection = { text: string; page: number };
export type PdfDocumentHandle = { goToPage: (page: number) => void; find: (words?: string) => void };
export const GAP = 14;
export type Opened = {
  pdfjs: PdfJs;
  doc: PDFDocumentProxy;
  url: string;
  linesOf: (page: number) => Promise<ScannedLine[] | null>;
};
export type Size = { width: number; height: number };

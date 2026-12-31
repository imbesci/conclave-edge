import {
  type ReactNode,
  type ForwardedRef,
  type Dispatch,
  type SetStateAction,
  type RefObject,
  useRef,
  useCallback,
  useImperativeHandle,
  useEffect,
} from "react";
import type { PdfSelection, PdfDocumentHandle, Size } from "./pdf-document-types";
import { usePdfSearch } from "./usePdfSearch";

type UsePdfInteractionOptions = {
  selectionAction: ((selection: PdfSelection, done: () => void) => ReactNode) | undefined;
  ref: ForwardedRef<PdfDocumentHandle>;
  setSizes: Dispatch<SetStateAction<Record<number, Size>>>;
  setHits: Dispatch<SetStateAction<{ page: number; nth: number }[] | null>>;
  selection: (PdfSelection & { x: number; y: number }) | null;
  setSelection: Dispatch<SetStateAction<(PdfSelection & { x: number; y: number }) | null>>;
  scrollRef: RefObject<HTMLDivElement | null>;
  topsRef: RefObject<number[]>;
  goToPage: (p: number) => void;
  pdfSearch: ReturnType<typeof usePdfSearch>;
};
export function usePdfInteraction({
  selectionAction,
  ref,
  setSizes,
  setHits,
  selection,
  setSelection,
  scrollRef,
  topsRef,
  goToPage,
  pdfSearch,
}: UsePdfInteractionOptions) {
  const { goalRef, setFinding, setQuery } = pdfSearch;

  const findRef = useRef<HTMLInputElement>(null);
  const openFind = useCallback((words?: string) => {
    setFinding(true);
    if (words !== undefined) setQuery(words);
    window.setTimeout(() => {
      findRef.current?.focus();
      findRef.current?.select();
    }, 0);
  }, []);
  useImperativeHandle(ref, () => ({ goToPage, find: openFind }), [goToPage, openFind]);
  const stopFinding = () => {
    setFinding(false);
    setHits(null);
    setQuery("");
  };
  const onMarked = useCallback((p: number, kind: "quote" | "hit", top: number, height: number) => {
    const goal = goalRef.current;
    const el = scrollRef.current;
    if (!goal || !el || goal.page !== p || (goal.quote === null) !== (kind === "hit")) return;
    goalRef.current = null;
    const y = topsRef.current[p - 1]! + top;
    const visible = y >= el.scrollTop + 40 && y + height <= el.scrollTop + el.clientHeight - 40;
    if (!visible) el.scrollTop = Math.max(0, y - el.clientHeight * 0.3);
  }, []);
  const onSize = useCallback((p: number, size: Size) => {
    setSizes((all) => {
      const known = all[p] ?? all[1];
      return known && Math.abs(known.width - size.width) < 0.5 && Math.abs(known.height - size.height) < 0.5
        ? all
        : { ...all, [p]: size };
    });
  }, []);
  const readSelection = () => {
    if (!selectionAction) return;
    const sel = window.getSelection();
    const text = sel?.toString().replace(/\s+/g, " ").trim() ?? "";
    const el = scrollRef.current;
    const node = sel?.anchorNode;
    const holder = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(
      "[data-pdf-page]",
    );
    if (!sel?.rangeCount || !text || !el || !holder || !el.contains(holder)) return setSelection(null);
    const box = sel.getRangeAt(0).getBoundingClientRect();
    const outer = el.getBoundingClientRect();
    setSelection({
      text: text.slice(0, 1000),
      page: Number(holder.dataset.pdfPage),
      x: Math.max(8, Math.min(outer.width - 190, box.left - outer.left)) + el.scrollLeft,
      y: box.bottom - outer.top + el.scrollTop + 6,
    });
  };
  const endSelection = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }, []);
  useEffect(() => {
    if (!selection) return;
    const onChange = () => {
      if (!window.getSelection()?.toString().trim()) setSelection(null);
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [selection]);
  return { findRef, openFind, stopFinding, onMarked, onSize, readSelection, endSelection };
}

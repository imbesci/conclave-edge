import { findQuoteRanges, findAll } from "@/lib/files/pdf-text";
import {
  type RefObject,
  type Dispatch,
  type SetStateAction,
  useCallback,
  useRef,
  useState,
  useEffect,
} from "react";
import type { PdfQuote, Opened } from "./pdf-document-types";
import { usePdfPages } from "./usePdfPages";

type UsePdfSearchOptions = {
  url: string;
  page: number | null;
  target: string | number;
  quotes: PdfQuote[];
  callbacks: RefObject<{
    onPageCount: ((n: number) => void) | undefined;
    onPageChange: ((page: number) => void) | undefined;
    onQuoteFound: ((found: boolean) => void) | undefined;
    onLoadError: (() => void) | undefined;
  }>;
  opened: Opened | null;
  textsRef: RefObject<Map<number, string[]>>;
  setFound: Dispatch<SetStateAction<{ quote: PdfQuote; page: number }[]>>;
  setHits: Dispatch<SetStateAction<{ page: number; nth: number }[] | null>>;
  pdfPages: ReturnType<typeof usePdfPages>;
};
export function usePdfSearch({
  url,
  page,
  target,
  quotes,
  callbacks,
  opened,
  textsRef,
  setFound,
  setHits,
  pdfPages,
}: UsePdfSearchOptions) {
  const { placeRef, view, goToPage } = pdfPages;

  const textOf = useCallback(async (from: Opened, p: number): Promise<string[]> => {
    const known = textsRef.current.get(p);
    if (known) return known;
    const lines = await from.linesOf(p);
    const items = lines
      ? lines.map((l) => l[0])
      : (await (await from.doc.getPage(p)).getTextContent()).items.flatMap((i) =>
          "str" in i ? [i.str] : [],
        );
    textsRef.current.set(p, items);
    return items;
  }, []);
  const quotesKey = JSON.stringify(quotes);
  const goalRef = useRef<{ page: number; quote: string | null } | null>(null);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!opened || opened.url !== url) return;
    let live = true;
    goalRef.current = null;
    setHits(null);
    setQuery("");
    setFinding(false);
    const active = quotes.find((q) => q.active);
    const start = active?.page ?? page;
    if (start) goToPage(start);
    else if (!active) goToPage(1);
    (async () => {
      const pages = Array.from({ length: opened.doc.numPages }, (_, i) => i + 1);
      const at: { quote: PdfQuote; page: number }[] = [];
      for (const quote of quotes) {
        const hint = quote.page && quote.page <= pages.length ? quote.page : null;
        const near = hint ? [hint, hint - 1, hint + 1].filter((p) => p >= 1 && p <= pages.length) : [];
        const order = quote.active ? [...near, ...pages.filter((p) => !near.includes(p))] : near;
        for (const p of order) {
          const items = await textOf(opened, p);
          if (!live) return;
          if (!findQuoteRanges(items, quote.quote).length) continue;
          at.push({ quote, page: p });
          break;
        }
      }
      const main = at.find((f) => f.quote.active);
      if (main) goalRef.current = { page: main.page, quote: main.quote.quote };
      setFound(at);
      if (main && main.page !== start) goToPage(main.page);
      if (active) callbacks.current.onQuoteFound?.(Boolean(main));
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [opened, url, page, target, quotesKey]);
  useEffect(() => {
    if (!opened || !finding || !query.trim()) {
      setHits(null);
      return;
    }
    let live = true;
    const wait = window.setTimeout(async () => {
      const all: { page: number; nth: number }[] = [];
      for (let p = 1; p <= opened.doc.numPages && all.length < 1000; p++) {
        const items = await textOf(opened, p).catch(() => [] as string[]);
        if (!live) return;
        findAll(items, query).forEach((_, nth) => all.push({ page: p, nth }));
      }
      setHits(all);
      const next = all.findIndex((h) => h.page >= (placeRef.current?.page ?? 1));
      showHit(all, next < 0 ? 0 : next);
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(wait);
    };
  }, [opened, finding, query, textOf]);
  const [hit, setHit] = useState(0);
  const showHit = (all: { page: number; nth: number }[], i: number) => {
    if (!all.length) return;
    const n = (i + all.length) % all.length;
    setHit(n);
    goalRef.current = { page: all[n]!.page, quote: null };
    if (all[n]!.page < view.from || all[n]!.page > view.to) goToPage(all[n]!.page);
  };
  return { goalRef, finding, setFinding, query, setQuery, showHit, hit };
}

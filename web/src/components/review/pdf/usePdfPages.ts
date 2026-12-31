import {
  type RefObject,
  type Dispatch,
  type SetStateAction,
  useMemo,
  useRef,
  useLayoutEffect,
  useState,
  useCallback,
  useEffect,
} from "react";
import { type Size, GAP } from "./pdf-document-types";

type UsePdfPagesOptions = {
  callbacks: RefObject<{
    onPageCount: ((n: number) => void) | undefined;
    onPageChange: ((page: number) => void) | undefined;
    onQuoteFound: ((found: boolean) => void) | undefined;
    onLoadError: (() => void) | undefined;
  }>;
  sizes: Record<number, Size>;
  current: number;
  setCurrent: Dispatch<SetStateAction<number>>;
  scrollRef: RefObject<HTMLDivElement | null>;
  room: number;
  count: number;
  first: Size;
  scale: number;
};
export function usePdfPages({
  callbacks,
  sizes,
  current,
  setCurrent,
  scrollRef,
  room,
  count,
  first,
  scale,
}: UsePdfPagesOptions) {
  const tops = useMemo(() => {
    const out: number[] = [];
    let y = GAP;
    for (let p = 1; p <= count; p++) {
      out.push(y);
      y += ((sizes[p] ?? first)?.height ?? 0) * scale + GAP;
    }
    out.push(y);
    return out;
  }, [count, sizes, first, scale]);
  const topsRef = useRef(tops);
  const placeRef = useRef<{ page: number; share: number } | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const place = placeRef.current;
    if (el && place && topsRef.current !== tops && tops.length > place.page) {
      const top = tops[place.page - 1]!;
      el.scrollTop = top + place.share * (tops[place.page]! - top);
    }
    topsRef.current = tops;
  }, [tops]);
  const [view, setView] = useState({ from: 0, to: 0 });
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || topsRef.current.length < 2) return;
    const all = topsRef.current;
    const at = (y: number) => {
      let lo = 0;
      let hi = all.length - 2;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (all[mid]! <= y) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };
    const height = el.clientHeight || 800;
    const top = at(el.scrollTop);
    placeRef.current = {
      page: top,
      share: (el.scrollTop - all[top - 1]!) / Math.max(1, all[top]! - all[top - 1]!),
    };
    setView({ from: at(el.scrollTop - height), to: at(el.scrollTop + 2 * height) });
    const middle = at(el.scrollTop + height * 0.4);
    setCurrent((p) => (p === middle ? p : middle));
  }, []);
  useEffect(onScroll, [onScroll, tops, room]);
  useEffect(() => {
    if (count) callbacks.current.onPageChange?.(current);
  }, [current, count]);
  const goToPage = useCallback(
    (p: number) => {
      const el = scrollRef.current;
      const all = topsRef.current;
      if (!el || all.length < 2) return;
      const n = Math.max(1, Math.min(all.length - 1, Math.floor(p)));
      el.scrollTop = Math.max(0, all[n - 1]! - GAP / 2);
      onScroll();
    },
    [onScroll],
  );
  return { tops, topsRef, placeRef, view, onScroll, goToPage };
}

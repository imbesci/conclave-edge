import { typingInField } from "@/lib/format/typing-in-field";
import { useRef, useCallback, useState, useEffect, type RefObject } from "react";
import { MIN_WIDTH, DEFAULT_WIDTH } from "../drawer-width";

export const WIDTH_STORAGE_KEY = "conclave.artifactWidth";
export const PANEL_WIDTH_STORAGE_KEY = "conclave.sourcePanelWidth";
export function readInitialWidth(panel: boolean): number {
  try {
    const raw = Number(localStorage.getItem(panel ? PANEL_WIDTH_STORAGE_KEY : WIDTH_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_WIDTH && raw <= 4000) return raw;
  } catch {}
  return panel
    ? Math.max(DEFAULT_WIDTH, Math.min(1100, Math.round(window.innerWidth * 0.62)))
    : DEFAULT_WIDTH;
}
function useDrawerResize(
  layout: "split" | "panel" | "embedded",
  onFullChange: ((full: boolean) => void) | undefined,
  drawerRef: RefObject<HTMLElement | null>,
  computeBounds: () => { maxW: number; shouldOverlay: boolean },
) {
  const [drawerWidth, setDrawerWidth] = useState<number>(() => readInitialWidth(layout === "panel"));
  const [maxDrawerWidth, setMaxDrawerWidth] = useState<number>(1100);
  const persistWidth = useCallback(
    (w: number) => {
      const { maxW } = computeBounds();
      const clamped = Math.min(maxW, Math.max(MIN_WIDTH, Math.round(w)));
      setMaxDrawerWidth(maxW);
      setDrawerWidth(clamped);
      try {
        localStorage.setItem(
          layout === "panel" ? PANEL_WIDTH_STORAGE_KEY : WIDTH_STORAGE_KEY,
          String(clamped),
        );
      } catch {}
    },
    [computeBounds, layout],
  );
  const [overlayMode, setOverlayMode] = useState<boolean>(false);
  useEffect(() => {
    if (layout === "embedded") return;
    const syncBounds = () => {
      const { maxW, shouldOverlay } = computeBounds();
      setOverlayMode(shouldOverlay);
      setMaxDrawerWidth(maxW);
      setDrawerWidth((prev) => Math.min(maxW, Math.max(MIN_WIDTH, prev)));
    };
    syncBounds();
    window.addEventListener("resize", syncBounds);
    const parent = drawerRef.current?.parentElement;
    const ro = typeof ResizeObserver !== "undefined" && parent ? new ResizeObserver(syncBounds) : null;
    if (ro && parent) ro.observe(parent);
    return () => {
      window.removeEventListener("resize", syncBounds);
      ro?.disconnect();
    };
  }, [computeBounds, layout]);
  const [resizing, setResizing] = useState(false);
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = drawerWidth;
    setResizing(true);
    const onMove = (ev: PointerEvent) => persistWidth(startW + (startX - ev.clientX));
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const onFullChangeRef = useRef(onFullChange);
  onFullChangeRef.current = onFullChange;
  const [full, setFull] = useState(false);
  useEffect(() => {
    onFullChangeRef.current?.(full);
  }, [full]);
  useEffect(() => () => onFullChangeRef.current?.(false), []);
  useEffect(() => {
    if (!full) return;
    const blockingOverlay =
      layout === "panel"
        ? ".evidence-modal-layer .overlay, .cmdk-overlay, .confirm-overlay, [data-testid='conclave-reauth-overlay'], [role='menu']:not([hidden]), [role='listbox']"
        : ".overlay, [role='menu']:not([hidden]), [role='listbox']";
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(blockingOverlay)) return;
      if (typingInField(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setFull(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
    };
  }, [full, layout]);
  return { drawerWidth, maxDrawerWidth, persistWidth, overlayMode, resizing, startResize, full, setFull };
}

export function useDrawerSize(
  layout: "split" | "panel" | "embedded",
  onFullChange: ((full: boolean) => void) | undefined,
) {
  const drawerRef = useRef<HTMLElement>(null);
  const computeBounds = useCallback(() => {
    if (layout === "panel") return { maxW: Math.max(320, window.innerWidth), shouldOverlay: false };
    const shellW =
      drawerRef.current?.parentElement?.clientWidth ||
      Math.max(320, window.innerWidth - (window.innerWidth > 960 ? 244 : 0));
    const minChatW = 360;
    const shouldOverlay = window.innerWidth <= 960 || shellW < MIN_WIDTH + minChatW;
    const maxW = shouldOverlay
      ? Math.max(MIN_WIDTH, Math.min(960, window.innerWidth))
      : Math.max(MIN_WIDTH, Math.min(1200, shellW - minChatW));
    return { maxW, shouldOverlay };
  }, [layout]);
  const { drawerWidth, maxDrawerWidth, persistWidth, overlayMode, resizing, startResize, full, setFull } =
    useDrawerResize(layout, onFullChange, drawerRef, computeBounds);
  return {
    drawerRef,
    computeBounds,
    drawerWidth,
    maxDrawerWidth,
    persistWidth,
    overlayMode,
    resizing,
    startResize,
    full,
    setFull,
  };
}

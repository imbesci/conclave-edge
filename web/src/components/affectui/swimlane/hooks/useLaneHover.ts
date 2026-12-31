import {
  type Dispatch,
  type SetStateAction,
  type RefObject,
  type KeyboardEvent,
  useRef,
  useLayoutEffect,
  useState,
} from "react";
import type { SwimlaneAgent, SwimlaneTask, SwimlaneMenuItem } from "../swimlane-types";

type UseLaneHoverOptions = {
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  menuItems: SwimlaneMenuItem[] | undefined;
  onMenuClick: (() => void) | undefined;
  showMenuProp: boolean | undefined;
  showFooter: boolean;
  hoveredLaneIdProp: string | null | undefined;
  onLaneHover: ((lane: SwimlaneAgent | null) => void) | undefined;
  isExpanded: boolean;
  setHoveredLaneState: Dispatch<SetStateAction<string | null>>;
  onLaneHoverRef: RefObject<((lane: SwimlaneAgent | null) => void) | undefined>;
  setIsMorphing: Dispatch<SetStateAction<boolean>>;
};

type UseLaneMenuOptions = {
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  menuItems: SwimlaneMenuItem[] | undefined;
  onMenuClick: (() => void) | undefined;
  showMenuProp: boolean | undefined;
  showFooter: boolean;
  hoveredLaneIdProp: string | null | undefined;
  onLaneHover: ((lane: SwimlaneAgent | null) => void) | undefined;
  isExpanded: boolean;
  setHoveredLaneState: Dispatch<SetStateAction<string | null>>;
  onLaneHoverRef: RefObject<((lane: SwimlaneAgent | null) => void) | undefined>;
  setIsMorphing: Dispatch<SetStateAction<boolean>>;
};

function useMenuKeys(isExpanded: boolean, menuContentRef: RefObject<HTMLDivElement | null>) {
  const focusMenuItemAt = (index: number) => {
    const buttons = Array.from(
      menuContentRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (buttons.length === 0) return;
    const wrapped = ((index % buttons.length) + buttons.length) % buttons.length;
    buttons[wrapped]?.focus();
  };
  const handleMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(
      menuContentRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (buttons.length === 0) return;
    const currentIdx = buttons.findIndex((b) => b === document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusMenuItemAt(currentIdx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusMenuItemAt(currentIdx <= 0 ? buttons.length - 1 : currentIdx - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusMenuItemAt(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusMenuItemAt(buttons.length - 1);
    }
  };
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(344);
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 40) setViewportWidth(w);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded]);
  return { focusMenuItemAt, handleMenuKeyDown, viewportRef, viewportWidth };
}

function useLaneMenuBehavior(
  {
    lanes,
    tasks,
    menuItems,
    onMenuClick,
    showMenuProp,
    showFooter,
    hoveredLaneIdProp,
    onLaneHover,
    isExpanded,
    setHoveredLaneState,
    onLaneHoverRef,
    setIsMorphing,
  }: UseLaneMenuOptions,
  prevExpandedRef: RefObject<boolean>,
) {
  useLayoutEffect(() => {
    if (prevExpandedRef.current !== isExpanded) {
      prevExpandedRef.current = isExpanded;
      setIsMorphing(true);
      if (!isExpanded && hoveredLaneIdProp === undefined) {
        setHoveredLaneState((prev) => {
          if (prev !== null) onLaneHoverRef.current?.(null);
          return null;
        });
      }
      const timer = window.setTimeout(() => setIsMorphing(false), 440);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isExpanded, hoveredLaneIdProp]);
  const handleLaneEnter = (lane: SwimlaneAgent) => {
    if (hoveredLaneIdProp === undefined) setHoveredLaneState(lane.id);
    onLaneHover?.(lane);
  };
  const handleLaneLeave = () => {
    if (hoveredLaneIdProp === undefined) setHoveredLaneState(null);
    onLaneHover?.(null);
  };
  const [measuredBodyHeight, setMeasuredBodyHeight] = useState<number | "auto">("auto");
  const bodyMeasureRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bodyMeasureRef.current;
    if (!el) return;
    const syncHeight = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setMeasuredBodyHeight(Math.round(h));
    };
    syncHeight();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded, lanes.length, tasks.length, showFooter]);
  const hasMenuAction = Boolean((menuItems && menuItems.length > 0) || onMenuClick);
  const shouldShowMenu = showMenuProp ?? hasMenuAction;
  const menuContentRef = useRef<HTMLDivElement>(null);
  const { focusMenuItemAt, handleMenuKeyDown, viewportRef, viewportWidth } = useMenuKeys(
    isExpanded,
    menuContentRef,
  );

  return {
    handleLaneEnter,
    handleLaneLeave,
    measuredBodyHeight,
    bodyMeasureRef,
    shouldShowMenu,
    menuContentRef,
    focusMenuItemAt,
    handleMenuKeyDown,
    viewportRef,
    viewportWidth,
  };
}

function useLaneMenu(options: UseLaneMenuOptions): {
  handleLaneEnter: (lane: SwimlaneAgent) => void;
  handleLaneLeave: () => void;
  measuredBodyHeight: number | "auto";
  bodyMeasureRef: RefObject<HTMLDivElement | null>;
  shouldShowMenu: boolean;
  menuContentRef: RefObject<HTMLDivElement | null>;
  focusMenuItemAt: (index: number) => void;
  handleMenuKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  viewportRef: RefObject<HTMLDivElement | null>;
  viewportWidth: number;
} {
  const { isExpanded } = options;
  const prevExpandedRef = useRef(isExpanded);
  const {
    handleLaneEnter,
    handleLaneLeave,
    measuredBodyHeight,
    bodyMeasureRef,
    shouldShowMenu,
    menuContentRef,
    focusMenuItemAt,
    handleMenuKeyDown,
    viewportRef,
    viewportWidth,
  } = useLaneMenuBehavior(options, prevExpandedRef);

  return {
    handleLaneEnter,
    handleLaneLeave,
    measuredBodyHeight,
    bodyMeasureRef,
    shouldShowMenu,
    menuContentRef,
    focusMenuItemAt,
    handleMenuKeyDown,
    viewportRef,
    viewportWidth,
  };
}

export function useLaneHover({
  lanes,
  tasks,
  menuItems,
  onMenuClick,
  showMenuProp,
  showFooter,
  hoveredLaneIdProp,
  onLaneHover,
  isExpanded,
  setHoveredLaneState,
  onLaneHoverRef,
  setIsMorphing,
}: UseLaneHoverOptions): {
  handleLaneEnter: (lane: SwimlaneAgent) => void;
  handleLaneLeave: () => void;
  measuredBodyHeight: number | "auto";
  bodyMeasureRef: RefObject<HTMLDivElement | null>;
  shouldShowMenu: boolean;
  menuContentRef: RefObject<HTMLDivElement | null>;
  focusMenuItemAt: (index: number) => void;
  handleMenuKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  viewportRef: RefObject<HTMLDivElement | null>;
  viewportWidth: number;
} {
  const {
    handleLaneEnter,
    handleLaneLeave,
    measuredBodyHeight,
    bodyMeasureRef,
    shouldShowMenu,
    menuContentRef,
    focusMenuItemAt,
    handleMenuKeyDown,
    viewportRef,
    viewportWidth,
  } = useLaneMenu({
    lanes,
    tasks,
    menuItems,
    onMenuClick,
    showMenuProp,
    showFooter,
    hoveredLaneIdProp,
    onLaneHover,
    isExpanded,
    setHoveredLaneState,
    onLaneHoverRef,
    setIsMorphing,
  });
  return {
    handleLaneEnter,
    handleLaneLeave,
    measuredBodyHeight,
    bodyMeasureRef,
    shouldShowMenu,
    menuContentRef,
    focusMenuItemAt,
    handleMenuKeyDown,
    viewportRef,
    viewportWidth,
  };
}

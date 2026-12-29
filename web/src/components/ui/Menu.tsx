import { MoreHorizontal } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

/**
 * A small "more" menu. Its items stay mounted while it is closed, so a feature that keeps its own state
 * (a dialog, a running check) can put its button in here with `InMenu`.
 */
export function Menu({
  label = "More",
  align = "start",
  trigger,
  triggerClassName = "ai-act-btn is-icon",
  className,
  slotRef,
  children,
}: {
  label?: string;
  align?: "start" | "end";
  trigger?: ReactNode;
  triggerClassName?: string;
  className?: string;
  slotRef?: (el: HTMLElement | null) => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [shiftX, setShiftX] = useState(0);
  const wrap = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!open || !button.current || !list.current) {
      setShiftX(0);
      return;
    }
    const r = button.current.getBoundingClientRect();
    const h = list.current.offsetHeight + 12;
    // Room is measured inside the scrolling area, so the menu is not cut off by the composer.
    let box: HTMLElement | null = wrap.current;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    const edge = box?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    setUp(r.bottom + h > Math.min(edge.bottom, window.innerHeight) && r.top - h > Math.max(edge.top, 0));

    // Clamp horizontally inside the viewport (pad 8px) so end/start menus never clip off mobile screens.
    const w = list.current.offsetWidth;
    const naturalLeft = align === "end" ? r.right - w : r.left;
    const naturalRight = naturalLeft + w;
    const minLeft = 8;
    const maxRight = window.innerWidth - 8;
    let dx = 0;
    if (naturalLeft < minLeft) dx = minLeft - naturalLeft;
    else if (naturalRight > maxRight) dx = maxRight - naturalRight;
    setShiftX(Math.round(dx));
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [
        ...(list.current?.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]") ?? []),
      ].filter((el) => el.getClientRects().length > 0);
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? at + 1 : at < 0 ? items.length - 1 : at - 1;
      items[(next + items.length) % items.length]!.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);

  return (
    <span ref={wrap} className={cn("menu-wrap", open && "is-open", className)}>
      <button
        ref={button}
        type="button"
        className={triggerClassName}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger ?? <MoreHorizontal size={15} />}
      </button>
      <div
        ref={(el) => {
          list.current = el;
          slotRef?.(el);
        }}
        className={cn("menu-list", up && "is-up", align === "end" && "is-end")}
        style={shiftX ? { transform: `translateX(${shiftX}px)` } : undefined}
        hidden={!open}
        onClick={() => setOpen(false)}
      >
        {children}
      </div>
    </span>
  );
}

export function MenuItem({
  icon,
  className,
  children,
  ...rest
}: { icon?: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={cn("menu-item", className)} {...rest}>
      {icon}
      <span>{children}</span>
    </button>
  );
}

/** The open menu a message offers to the features attached to it. */
export const MenuSlotContext = createContext<HTMLElement | null>(null);

/** Puts a feature's button in the surrounding menu, or leaves it in place when there is none. */
export function InMenu({ children }: { children: ReactNode }) {
  const slot = useContext(MenuSlotContext);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export type SegmentOption<T extends string> = {
  id: T;
  label: string;
  count?: number | string;
  icon?: ReactNode;
  dot?: "warn" | "accent";
  disabled?: boolean;
};

export function SegmentedControl<T extends string>({
  items,
  value,
  onChange,
  label,
  role = "group",
  size = "default",
  fullWidth = false,
  disabled = false,
  className,
}: {
  items: readonly SegmentOption<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  role?: "group" | "radiogroup" | "tablist";
  size?: "sm" | "default";
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const enabled = items.filter((item) => !item.disabled && !disabled);
    if (enabled.length === 0) return;
    let next: SegmentOption<T> | undefined;
    if (e.key === "Home") next = enabled[0];
    else if (e.key === "End") next = enabled[enabled.length - 1];
    else {
      const curIdx = enabled.findIndex((item) => item.id === items[idx]?.id);
      if (curIdx >= 0) next = enabled[(curIdx + step + enabled.length) % enabled.length];
    }
    if (!next) return;
    refs.current[next.id]?.focus();
    onChange(next.id);
  };

  return (
    <div
      role={role}
      aria-label={label}
      className={cn(
        "inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[6px] border border-border bg-[var(--seg)] p-[2px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        size === "sm" ? "h-[30px]" : "h-8",
        fullWidth && "flex w-full",
        className,
      )}
    >
      {items.map((item, idx) => {
        const active = item.id === value;
        const itemDisabled = Boolean(disabled || item.disabled);
        const itemRole = role === "radiogroup" ? "radio" : role === "tablist" ? "tab" : undefined;
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[item.id] = el;
            }}
            type="button"
            role={itemRole}
            aria-checked={role === "radiogroup" ? active : undefined}
            aria-selected={role === "tablist" ? active : undefined}
            aria-pressed={role === "group" ? active : undefined}
            tabIndex={role === "group" ? 0 : active ? 0 : -1}
            disabled={itemDisabled}
            onKeyDown={(e) => onKeyDown(e, idx)}
            onClick={() => onChange(item.id)}
            className={cn(
              "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 max-sm:gap-1 whitespace-nowrap rounded-[4px] px-2.5 max-sm:px-2 font-medium transition-colors duration-120",
              "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70",
              "disabled:cursor-not-allowed disabled:opacity-45",
              size === "sm" ? "h-[24px] text-[12px]" : "h-[26px] text-[12.5px] max-sm:text-[12px]",
              fullWidth && "min-w-0 flex-1",
              active
                ? "border border-[var(--line-strong)] bg-[var(--seg-on)] text-foreground"
                : "border border-transparent bg-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {item.dot && (
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  item.dot === "warn" ? "bg-[var(--warn-line)]" : "bg-[var(--brand-accent)]",
                )}
                aria-hidden="true"
              />
            )}
            {item.icon}
            <span className="truncate">{item.label}</span>
            {item.count !== undefined && item.count !== 0 && item.count !== "" && (
              <>
                {" "}
                <span className="font-mono text-[11px] font-normal tabular-nums text-muted-foreground">
                  {typeof item.count === "number" ? item.count.toLocaleString() : item.count}
                </span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

import { type RefObject, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SegmentOption<T extends string = string> = {
  value: T;
  label?: ReactNode;
  icon?: ReactNode;
  count?: number | string;
  badge?: ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
  controls?: string;
};

export type SegmentedControlProps<T extends string = string> = {
  options: SegmentOption<T>[];
  value?: T;
  defaultValue?: T;
  onChange?: (value: T) => void;
  size?: "sm" | "md" | "lg";
  variant?: "tray" | "underline";
  fullWidth?: boolean;
  kind?: "radio" | "tabs";
  disabled?: boolean;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;
};

type SegmentedOptionsProps<T extends string> = {
  variant: "tray" | "underline";
  fullWidth: boolean;
  kind: "radio" | "tabs";
  disabled: boolean;
  ariaLabel: string | undefined;
  ariaLabelledby: string | undefined;
  className: string | undefined;
  options: SegmentOption<T>[];
  current: T | undefined;
  btnRefs: RefObject<Map<string, HTMLButtonElement>>;
  select: (v: T, focusBtn?: boolean) => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  pad: string;
};

function SegmentedOptions<T extends string>({
  variant,
  fullWidth,
  kind,
  disabled,
  ariaLabel,
  ariaLabelledby,
  className,
  options,
  current,
  btnRefs,
  select,
  onKeyDown,
  pad,
}: SegmentedOptionsProps<T>) {
  return (
    <div
      role={kind === "tabs" ? "tablist" : "radiogroup"}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledby}
      onKeyDown={onKeyDown}
      className={cn(
        "ui-seg inline-flex items-center gap-0.5 max-w-full overflow-x-auto",
        variant === "tray"
          ? "rounded-lg border border-border bg-muted/70 p-0.5"
          : "border-b border-border gap-1",
        fullWidth && "w-full",
        disabled && "opacity-60 pointer-events-none",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === current;
        const itemDisabled = disabled || Boolean(opt.disabled);
        return (
          <button
            key={String(opt.value)}
            ref={(el) => {
              if (el) btnRefs.current.set(String(opt.value), el);
              else btnRefs.current.delete(String(opt.value));
            }}
            type="button"
            role={kind === "tabs" ? "tab" : "radio"}
            aria-checked={kind === "radio" ? active : undefined}
            aria-selected={kind === "tabs" ? active : undefined}
            aria-label={opt.ariaLabel}
            aria-controls={kind === "tabs" ? opt.controls : undefined}
            disabled={itemDisabled}
            tabIndex={active ? 0 : -1}
            onClick={() => select(opt.value)}
            className={cn(
              "ui-seg__opt inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors cursor-pointer select-none",
              pad,
              fullWidth && "flex-1",
              variant === "tray"
                ? cn(
                    "rounded-md",
                    active
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )
                : cn(
                    "border-b-2 -mb-px rounded-none",
                    active
                      ? "border-foreground text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  ),
              itemDisabled && "opacity-45 cursor-not-allowed",
            )}
          >
            {opt.icon}
            {opt.label != null && <span>{opt.label}</span>}
            {opt.count != null && <span className="text-[11px] opacity-70 tabular-nums">{opt.count}</span>}
            {opt.badge}
          </button>
        );
      })}
    </div>
  );
}

export function SegmentedControl<T extends string = string>({
  options: rawOptions,
  value,
  defaultValue,
  onChange,
  size = "md",
  variant = "tray",
  fullWidth = false,
  kind = "radio",
  disabled = false,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  className,
}: SegmentedControlProps<T>) {
  const options = useMemo(() => {
    const seen = new Set<string>();
    return (Array.isArray(rawOptions) ? rawOptions : []).filter((o): o is SegmentOption<T> => {
      if (!o || o.value == null || seen.has(String(o.value))) return false;
      seen.add(String(o.value));
      return true;
    });
  }, [rawOptions]);

  const [inner, setInner] = useState<T | undefined>(
    () => defaultValue ?? options.find((o) => !o.disabled)?.value,
  );
  const current = value !== undefined ? value : inner;
  const btnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const select = (v: T, focusBtn = false) => {
    const opt = options.find((o) => o.value === v);
    if (!opt || opt.disabled || disabled) return;
    if (v !== current) {
      if (value === undefined) setInner(v);
      onChange?.(v);
    }
    if (focusBtn) btnRefs.current.get(String(v))?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const enabled = options.filter((o) => !o.disabled);
    if (!enabled.length) return;
    const idx = Math.max(
      0,
      enabled.findIndex((o) => o.value === current),
    );
    let next: SegmentOption<T> | undefined;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = enabled[(idx + 1) % enabled.length];
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
      next = enabled[(idx - 1 + enabled.length) % enabled.length];
    else if (e.key === "Home") next = enabled[0];
    else if (e.key === "End") next = enabled[enabled.length - 1];
    if (next) {
      e.preventDefault();
      select(next.value, true);
    }
  };

  const pad =
    size === "sm"
      ? "px-2 py-1 text-xs max-sm:min-h-[29px] [@media(pointer:coarse)]:min-h-[29px]"
      : size === "lg"
        ? "px-3.5 py-2 text-sm"
        : "px-2.5 py-1.5 text-[12.5px]";

  return (
    <SegmentedOptions
      variant={variant}
      fullWidth={fullWidth}
      kind={kind}
      disabled={disabled}
      ariaLabel={ariaLabel}
      ariaLabelledby={ariaLabelledby}
      className={className}
      options={options}
      current={current}
      btnRefs={btnRefs}
      select={select}
      onKeyDown={onKeyDown}
      pad={pad}
    />
  );
}

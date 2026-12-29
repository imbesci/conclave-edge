import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Input } from "../../ui/primitives";

/** A labelled control. The label is quiet, so a row of them reads as values, not as a form. */
export function Field({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-[11.5px] font-medium text-[var(--muted-text)]">{label}</span>
      {children}
      {hint && <span className="text-[11.5px] leading-snug text-[var(--muted-text)]">{hint}</span>}
    </label>
  );
}

export function Select<T extends string>({
  value, options, onChange, ariaLabel, className, disabled,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <select
      className={cn("sc-select !w-full !max-w-none", className)}
      value={value}
      aria-label={ariaLabel}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Switch({
  checked, onChange, label, disabled, testId,
}: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      data-testid={testId}
      className="cb-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="cb-switch-track" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/**
 * A text box that only reports what it can read. While someone types "1." or clears the box, nothing is sent and
 * nothing snaps back; leaving the box shows the stored value again.
 */
export function DraftBox<T>({
  value, read, write, onChange, className, ...rest
}: {
  value: T;
  /** The value typed, or `undefined` when the text is not one yet. */
  read: (text: string) => T | undefined;
  write: (value: T) => string;
  onChange: (value: T) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const shown = write(value);
  const [text, setText] = useState(shown);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(shown);
  }, [shown]);
  return (
    <Input
      {...rest}
      className={className}
      value={text}
      onFocus={(e) => {
        editing.current = true;
        rest.onFocus?.(e);
      }}
      onChange={(e) => {
        setText(e.target.value);
        const next = read(e.target.value);
        if (next !== undefined) onChange(next);
      }}
      onBlur={(e) => {
        editing.current = false;
        setText(shown);
        rest.onBlur?.(e);
      }}
    />
  );
}

const readNumber = (text: string): number | undefined => {
  const t = text.trim().replace(/,/g, "").replace(/−/g, "-");
  return t !== "" && Number.isFinite(Number(t)) ? Number(t) : undefined;
};

/** A number. With `optional`, an empty box means "not set". */
export function NumberBox({
  value, onChange, optional, className, ...rest
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  optional?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <DraftBox<number | null>
      {...rest}
      inputMode="decimal"
      className={cn("text-right tabular-nums", className)}
      value={value ?? null}
      write={(v) => (v === null ? "" : String(v))}
      read={(text) => (optional && text.trim() === "" ? null : readNumber(text))}
      onChange={(v) => onChange(v ?? undefined)}
    />
  );
}

/** Text that is stored when the box is left, for values that must be checked whole, such as a name. */
export function CommitBox({
  value, onCommit, className, ...rest
}: { value: string; onCommit: (text: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <Input
      {...rest}
      className={className}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onBlur={() => {
        if (text !== value) onCommit(text);
        setText(value);
      }}
    />
  );
}

export function Section({
  title, hint, action, children, testId,
}: { title: string; hint?: string; action?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-2" data-testid={testId}>
      <div className="flex flex-col gap-0.5 sm:flex-row sm:min-h-7 sm:flex-wrap sm:items-baseline sm:gap-x-2.5 sm:gap-y-1">
        <div className="flex items-center justify-between gap-2 sm:contents">
          <h2 className="m-0 text-[14.5px] font-semibold tracking-[-0.01em]">{title}</h2>
          {action && <span className="shrink-0 sm:order-3 sm:ml-auto sm:self-center">{action}</span>}
        </div>
        {hint && <span className="text-[12.5px] text-[var(--muted-text)] sm:order-2">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/** The red line under a row that says what is wrong with it. */
export function Problems({ items }: { items: string[] | undefined }) {
  if (!items?.length) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[12.5px] leading-snug text-[var(--alert-ink)]" role="alert">
      {items.map((p, i) => <li key={i}>{p}</li>)}
    </ul>
  );
}

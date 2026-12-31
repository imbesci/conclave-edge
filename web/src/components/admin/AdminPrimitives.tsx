import { Search, Trash2, X } from "lucide-react";
import { useState, type HTMLAttributes, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Button } from "../ui/primitives";

const ALERT_TONE = {
  danger: "admin-alert-bar border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]",
  warn: "admin-alert-bar warn-tone border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
  success: "border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok-ink)]",
  info: "border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--text)]",
} as const;

export function AdminAlertBanner({
  tone = "danger",
  role,
  action,
  onDismiss,
  className,
  children,
}: {
  tone?: keyof typeof ALERT_TONE;
  role?: "alert" | "status";
  action?: ReactNode;
  onDismiss?: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[13px]",
        ALERT_TONE[tone],
        className,
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {(action || onDismiss) && (
        <div className="flex shrink-0 items-center gap-1.5">
          {action}
          {onDismiss && (
            <Button size="sm" variant="ghost" onClick={onDismiss}>
              Dismiss
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export type StatusTabOption<T extends string = string> = { id: T; label: string; count?: number };

export function AdminFilterBar<T extends string = string>({
  statusTabs,
  status,
  onStatusChange,
  statusLabel,
  search,
  onSearchChange,
  searchPlaceholder = "Search…",
  searchAriaLabel = "Search",
  filters,
  actions,
  className,
}: {
  statusTabs?: StatusTabOption<T>[];
  status?: T;
  onStatusChange?: (id: T) => void;
  statusLabel?: string;
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchAriaLabel?: string;
  filters?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 max-[540px]:[&>select]:max-w-full max-[540px]:[&>select]:flex-[1_1_140px]",
        className,
      )}
    >
      {statusTabs && onStatusChange && (
        <div className="seg" role="tablist" aria-label={statusLabel}>
          {statusTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={cn("admin-seg-btn", status === t.id && "on is-active")}
              onClick={() => onStatusChange(t.id)}
            >
              {t.label}
              {t.count !== undefined && <span className="seg-count">{t.count}</span>}
            </button>
          ))}
        </div>
      )}
      {onSearchChange !== undefined && (
        <div className="relative min-w-[165px] max-w-[260px] flex-[1_1_180px] max-[740px]:max-w-none max-[540px]:flex-[1_1_100%]">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-text)]"
          />
          <input
            className="h-[34px] w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] pl-[30px] pr-7 text-[13px] text-[var(--text)] transition-[border-color,box-shadow] duration-120 focus:border-[var(--ring)] focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--ring)_16%,transparent)] focus:outline-none"
            value={search ?? ""}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchAriaLabel}
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-[var(--muted-text)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
              onClick={() => onSearchChange("")}
            >
              <X size={12} />
            </button>
          )}
        </div>
      )}
      {filters}
      {actions && (
        <div className="ml-auto flex flex-wrap items-center gap-2 max-[740px]:ml-0 max-[740px]:w-full">
          {actions}
        </div>
      )}
    </div>
  );
}

export function AdminEmptyState({
  icon,
  title,
  description,
  action,
  role,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  role?: "alert" | "status";
}) {
  return (
    <div
      role={role}
      className="flex flex-col items-center gap-2 px-[18px] py-7 text-center text-[var(--muted-text)]"
    >
      {icon}
      <strong className="text-[var(--text)]">{title}</strong>
      {description && <span className="lbl">{description}</span>}
      {action}
    </div>
  );
}

export function ConfirmDeleteAction({
  onConfirm,
  busy = false,
  ariaLabel = "Delete",
  confirmLabel = "Confirm delete",
  renderIdle,
}: {
  onConfirm: () => Promise<void> | void;
  busy?: boolean;
  ariaLabel?: string;
  confirmLabel?: string;
  renderIdle?: (arm: () => void) => ReactNode;
}) {
  const [armed, setArmed] = useState(false);
  if (armed) {
    return (
      <>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy}
          onClick={async () => {
            await onConfirm();
            setArmed(false);
          }}
        >
          {confirmLabel}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setArmed(false)}>
          Cancel
        </Button>
      </>
    );
  }
  if (renderIdle) return <>{renderIdle(() => setArmed(true))}</>;
  return (
    <Button size="sm" variant="ghost" aria-label={ariaLabel} onClick={() => setArmed(true)}>
      <Trash2 size={12} />
    </Button>
  );
}

export function AdminCard({
  as: Tag = "article",
  paused = false,
  danger = false,
  className,
  children,
  ...rest
}: { as?: "article" | "section" | "div"; paused?: boolean; danger?: boolean } & HTMLAttributes<HTMLElement>) {
  return (
    <Tag
      className={cn(
        "policy-card relative flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)] transition-[border-color,opacity] duration-120 hover:border-[var(--line-strong)]",
        paused &&
          "is-paused bg-[color-mix(in_srgb,var(--card)_92%,var(--surface-subtle))] opacity-[0.78] hover:opacity-100",
        danger && "border-[var(--alert-line)] bg-[var(--alert-bg)]",
        className,
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export function AdminCardHeader({
  title,
  badges,
  subtitle,
  actions,
}: {
  title: ReactNode;
  badges?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2.5 max-[640px]:[&>*]:flex-[1_1_100%]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-[7px]">
          <span className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text)]">{title}</span>
          {badges}
        </div>
        {subtitle && <div className="lbl mt-1">{subtitle}</div>}
      </div>
      {actions && <div className="flex max-w-full flex-none flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  );
}

export const AdminMetaGrid = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div
    className={cn(
      "flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px] text-[var(--soft)]",
      className,
    )}
  >
    {children}
  </div>
);

export const AdminMetaItem = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="inline-flex flex-wrap items-center gap-[5px]">
    <span className="text-[12.5px] text-[var(--muted-text)]">{label}</span>
    {children}
  </div>
);

export const AdminSubRow = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div
    className={cn(
      "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-[11px] py-2",
      className,
    )}
  >
    {children}
  </div>
);

export const AdminSectionHead = ({
  icon,
  title,
  right,
}: {
  icon?: ReactNode;
  title: ReactNode;
  right?: ReactNode;
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2">
    <h2 className="m-0 flex items-center gap-[7px] text-[15px] font-semibold tracking-[-0.01em]">
      {icon}
      {title}
    </h2>
    {right}
  </div>
);

export const AdminFieldset = ({
  title,
  action,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) => (
  <div className="flex flex-col gap-2.5 rounded-[9px] border border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,var(--card))] px-[13px] py-[11px]">
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11.5px] font-semibold text-[var(--muted-text)]">{title}</span>
      {action}
    </div>
    {children}
  </div>
);

export const AdminField = ({
  label,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <label className={cn("form-field", className)}>
    <span className="lbl">{label}</span>
    {children}
    {hint && <span className="lbl">{hint}</span>}
  </label>
);

export function AdminToggle({
  checked,
  onChange,
  disabled,
  label,
  description,
  boxed = false,
  danger = false,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label: ReactNode;
  description?: ReactNode;
  boxed?: boolean;
  danger?: boolean;
  className?: string;
}) {
  if (boxed) {
    return (
      <label
        className={cn(
          "flex items-start gap-2.5 rounded-lg border border-[var(--line)] px-3 py-2.5",
          danger ? "bg-[var(--alert-bg)]" : "bg-[var(--surface-subtle)]",
          disabled ? "cursor-default" : "cursor-pointer",
          className,
        )}
      >
        <input
          type="checkbox"
          className="mt-0.5"
          disabled={disabled}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <div>
          <strong className="block text-[13.5px] font-semibold">{label}</strong>
          {description && <div className="lbl">{description}</div>}
        </div>
      </label>
    );
  }
  return (
    <label className={cn("lbl inline-flex items-center gap-1.5", !disabled && "cursor-pointer", className)}>
      <input
        type="checkbox"
        disabled={disabled}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function AdminToggleChip({
  selected = false,
  blocked = false,
  disabled = false,
  role,
  ariaSelected,
  ariaPressed,
  onClick,
  children,
}: {
  selected?: boolean;
  blocked?: boolean;
  disabled?: boolean;
  role?: "tab";
  ariaSelected?: boolean;
  ariaPressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-selected={ariaSelected}
      aria-pressed={ariaPressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-medium text-[var(--soft)] transition-all duration-110 hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:cursor-default disabled:opacity-50",
        selected &&
          "border-[var(--accent-line)] bg-[var(--accent-bg)] font-semibold text-[var(--accent-ink)]",
        blocked && "border-[var(--alert-line)] bg-[var(--alert-bg)] font-semibold text-[var(--alert-ink)]",
      )}
    >
      {children}
    </button>
  );
}

export const AdminDetailsBox = ({ summary, children }: { summary: ReactNode; children: ReactNode }) => (
  <details className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-[13px] py-[9px] text-[12.5px]">
    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 font-medium text-[var(--soft)] [&::-webkit-details-marker]:hidden">
      {summary}
    </summary>
    {children}
  </details>
);

export const AdminShowMore = ({ remaining, onMore }: { remaining: number; onMore: () => void }) =>
  remaining > 0 ? (
    <div className="flex justify-center pt-1">
      <Button variant="outline" size="sm" onClick={onMore}>
        Show more ({remaining} remaining)
      </Button>
    </div>
  ) : null;

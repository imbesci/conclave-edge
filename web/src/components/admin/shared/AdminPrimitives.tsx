import { Search, X } from "lucide-react";
import { type ReactNode } from "react";

import { cn } from "@/lib/utils";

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

import { Fragment, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export type BreadcrumbCrumb = {
  label: string;
  onClick?: () => void;
  title?: string;
};

export function WorkspaceHeader({
  leading,
  breadcrumbs,
  title,
  meta,
  actions,
  className,
  subtle = false,
}: {
  leading?: ReactNode;
  breadcrumbs?: BreadcrumbCrumb[];
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
  subtle?: boolean;
}) {
  return (
    <header
      className={cn(
        "ws-header z-[var(--z-sticky)] flex min-h-[50px] shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-1.5 max-[740px]:min-h-[48px] max-[740px]:gap-2 max-[740px]:px-3",
        subtle ? "bg-background/95 backdrop-blur-md" : "bg-background/95 backdrop-blur-md",
        className,
      )}
    >
      <div className="ws-header-main flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        {leading}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {breadcrumbs && breadcrumbs.length > 0 && (
            <nav
              aria-label="Breadcrumb"
              className="ws-breadcrumbs flex min-w-0 shrink items-center gap-1 text-[13px] text-muted-foreground max-[740px]:hidden"
            >
              {breadcrumbs.map((crumb, idx) => (
                <Fragment key={`${crumb.label}-${idx}`}>
                  {crumb.onClick ? (
                    <button
                      type="button"
                      title={crumb.title ?? crumb.label}
                      onClick={crumb.onClick}
                      className="max-w-[140px] truncate rounded-[5px] px-1.5 py-0.5 font-normal text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
                    >
                      {crumb.label}
                    </button>
                  ) : (
                    <span className="max-w-[140px] truncate px-1 font-normal text-muted-foreground">
                      {crumb.label}
                    </span>
                  )}
                  <span
                    className="shrink-0 select-none font-mono text-[14px] text-muted-foreground/45"
                    aria-hidden="true"
                  >
                    /
                  </span>
                </Fragment>
              ))}
            </nav>
          )}
          <div className="ws-title-slot flex min-w-0 flex-1 items-center gap-2 overflow-hidden">{title}</div>
        </div>
        {meta && <div className="ws-meta flex shrink-0 items-center gap-2 max-[740px]:gap-1.5">{meta}</div>}
      </div>

      {actions && (
        <div className="ws-actions flex shrink-0 items-center gap-1.5 max-[740px]:gap-1">{actions}</div>
      )}
    </header>
  );
}

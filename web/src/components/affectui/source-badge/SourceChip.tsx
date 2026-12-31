import { cn } from "@/lib/utils";
import { SourceBadge } from "./source-badge";
import { resolveSourceProvider } from "./source-badge-helpers";
import type { SourceChipItem } from "./source-badge-types";
import { sourceProviderLabel } from "./source-provider-label";

export type SourceChipProps = {
  source: SourceChipItem;
  onClick?: (source: SourceChipItem) => void;
  size?: "sm" | "md";
  className?: string;
};
function safeHref(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : undefined;
}

export function SourceChip({ source, onClick, size = "sm", className }: SourceChipProps) {
  const resolved = resolveSourceProvider(source);
  const fullLabel = source.providerName ? `${source.providerName} – ${source.title}` : source.title;
  const tooltip = source.meta ? `${fullLabel} · ${source.meta}` : fullLabel;
  const href = !onClick ? safeHref(source.url) : undefined;
  const interactive = Boolean(onClick || href);

  const chipClasses = cn(
    "inline-flex max-w-full min-w-0 items-center rounded-[8px] border border-border bg-card/90 text-foreground/90 transition-[background-color,border-color,color,box-shadow] duration-150",
    "dark:border-white/[0.085] dark:bg-white/[0.032] dark:text-foreground/90",
    size === "sm"
      ? "h-[30px] gap-[7px] pl-[6px] pr-[10px] text-[12.5px] leading-none"
      : "h-[34px] gap-2 pl-[7px] pr-3 text-[13px] leading-none",
    interactive &&
      "cursor-pointer hover:border-foreground/20 hover:bg-accent/70 hover:text-foreground dark:hover:border-white/[0.16] dark:hover:bg-white/[0.065] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
    className,
  );

  const inner = (
    <>
      <SourceBadge
        provider={source.provider}
        url={source.url}
        domain={source.domain}
        filename={source.filename}
        mimeType={source.mimeType}
        imageUrl={source.imageUrl}
        icon={source.icon}
        size={size === "sm" ? "sm" : "md"}
      />
      <span className="min-w-0 max-w-[240px] truncate font-[450] tracking-[-0.006em]">
        {source.providerName ? (
          <>
            <span>{source.providerName}</span>
            <span aria-hidden="true" className="mx-[4px] opacity-45">
              –
            </span>
            <span>{source.title}</span>
          </>
        ) : (
          <>
            <span className="sr-only">{sourceProviderLabel(resolved)} — </span>
            {source.title}
          </>
        )}
      </span>
    </>
  );

  if (onClick) {
    return (
      <button type="button" className={chipClasses} title={tooltip} onClick={() => onClick(source)}>
        {inner}
      </button>
    );
  }

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(chipClasses, "no-underline")}
        title={tooltip}
      >
        {inner}
      </a>
    );
  }

  return (
    <span className={chipClasses} title={tooltip}>
      {inner}
    </span>
  );
}

import { cn } from "@/lib/utils";
import { SourceBadge } from "./source-badge";
import { resolveSourceProvider } from "./source-badge-helpers";
import type { SourceChipItem, SourceBadgeSize, KnownSourceProvider } from "./source-badge-types";
import { sourceProviderLabel } from "./source-provider-label";

export type SourceStackProps = {
  sources: SourceChipItem[];
  max?: number;
  size?: SourceBadgeSize;
  className?: string;
};

export function SourceStack({ sources, max = 4, size = "xs", className }: SourceStackProps) {
  if (!sources.length) return null;
  const limit = Number.isFinite(max) && max >= 1 ? Math.floor(max) : 4;
  const unique: Array<{ source: SourceChipItem; provider: KnownSourceProvider }> = [];
  const seen = new Set<KnownSourceProvider>();
  for (const s of sources) {
    const provider = resolveSourceProvider(s);
    if (!seen.has(provider)) {
      seen.add(provider);
      unique.push({ source: s, provider });
    }
    if (unique.length >= limit) break;
  }

  const extra = Math.max(0, sources.length - unique.length);
  const providerNames = unique.map(({ provider }) => sourceProviderLabel(provider)).join(", ");
  const srSummary = extra > 0 ? `Sources: ${providerNames} and ${extra} more` : `Sources: ${providerNames}`;

  return (
    <span className={cn("inline-flex items-center", className)}>
      <span className="sr-only">{srSummary}</span>
      <span aria-hidden="true" className="inline-flex items-center gap-[3.5px]">
        {unique.map(({ source, provider }) => (
          <SourceBadge
            key={provider}
            provider={source.provider}
            url={source.url}
            domain={source.domain}
            filename={source.filename}
            mimeType={source.mimeType}
            imageUrl={source.imageUrl}
            icon={source.icon}
            size={size}
          />
        ))}
      </span>
      {extra > 0 && (
        <span
          aria-hidden="true"
          className="ml-1.5 text-[11.5px] font-medium tabular-nums text-muted-foreground"
        >
          +{extra}
        </span>
      )}
    </span>
  );
}

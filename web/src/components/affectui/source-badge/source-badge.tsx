import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

import type { ResolveSourceInput, SourceBadgeSize } from "./source-badge-types";
import { BRAND_ASSETS } from "./source-badge-constants";
import { resolveSourceProvider } from "./source-badge-helpers";
import { renderNativeGlyph } from "./render-native-glyph";

export function safeImageUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml)(?:;[^,]*)?,/i.test(trimmed)) return trimmed;
  if (/^blob:/i.test(trimmed)) return trimmed;
  if (/^\/assets\/[^\s?#]+(?:\?[^\s#]*)?$/i.test(trimmed)) return trimmed;
  return undefined;
}

const BADGE_BOX: Record<SourceBadgeSize, string> = {
  xs: "h-[16px] w-[16px] rounded-[4px] p-[2.5px]",
  sm: "h-[18px] w-[18px] rounded-[4.5px] p-[3px]",
  md: "h-[22px] w-[22px] rounded-[5.5px] p-[3.5px]",
};

export type SourceBadgeProps = ResolveSourceInput & {
  imageUrl?: string;
  icon?: ReactNode;
  size?: SourceBadgeSize;
  className?: string;
};

export function SourceBadge({
  provider,
  url,
  domain,
  filename,
  mimeType,
  imageUrl,
  icon,
  size = "sm",
  className,
}: SourceBadgeProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const resolved = resolveSourceProvider({ provider, url, domain, filename, mimeType });
  const asset = BRAND_ASSETS.get(resolved);
  const validImageUrl = safeImageUrl(imageUrl);

  if (icon) {
    return (
      <span
        aria-hidden="true"
        data-source-provider={resolved}
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden bg-muted text-foreground ring-1 ring-inset ring-border select-none",
          BADGE_BOX[size],
          className,
        )}
      >
        {icon}
      </span>
    );
  }

  if (validImageUrl && failedUrl !== validImageUrl) {
    return (
      <span
        aria-hidden="true"
        data-source-provider={resolved}
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden bg-white ring-1 ring-inset ring-black/10 dark:ring-white/12 select-none",
          BADGE_BOX[size],
          "p-0",
          className,
        )}
      >
        <img
          src={validImageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(validImageUrl)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  if (asset) {
    return (
      <span
        aria-hidden="true"
        data-source-provider={resolved}
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden select-none",
          BADGE_BOX[size],
          asset.tile === "dark"
            ? "bg-[#111114] ring-1 ring-inset ring-black/20 dark:ring-white/15"
            : "bg-white ring-1 ring-inset ring-black/8 dark:ring-white/10",
          className,
        )}
      >
        <img src={asset.src} alt="" draggable={false} className="h-full w-full object-contain" />
      </span>
    );
  }

  const native = renderNativeGlyph(resolved, size);
  return (
    <span
      aria-hidden="true"
      data-source-provider={resolved}
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden select-none",
        BADGE_BOX[size],
        native.tileClass,
        className,
      )}
    >
      {native.node}
    </span>
  );
}

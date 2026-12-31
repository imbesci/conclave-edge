import { cn } from "@/lib/utils";
import {
  BarChart3,
  BookOpen,
  Database,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  Globe,
  Landmark,
  Mail,
  Search,
  Shapes,
  ShieldCheck,
  Sparkles,
  Table2,
  Terminal,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { BRAND_ASSETS } from "./source-badge-constants";
import { resolveSourceProvider } from "./source-badge-helpers";
import type { KnownSourceProvider, ResolveSourceInput } from "./source-badge-types";

const MONOCHROME_MARKS = new Set<KnownSourceProvider>(["github", "x", "notion", "wikipedia", "linear"]);
function nativeGlyphIcon(provider: KnownSourceProvider, px: number): ReactNode {
  const props = { size: px, strokeWidth: 1.9, "aria-hidden": true as const };
  switch (provider) {
    case "bloomberg":
      return <BarChart3 {...props} />;
    case "sec":
      return <Landmark {...props} />;
    case "store1":
      return <Database {...props} />;
    case "docs":
      return <BookOpen {...props} />;
    case "crm":
      return <Users {...props} />;
    case "room_files":
      return <FileText {...props} />;
    case "memory":
      return <Sparkles {...props} />;
    case "grids":
      return <Table2 {...props} />;
    case "conclave":
      return <Search {...props} />;
    case "artifacts":
      return <FileCode2 {...props} />;
    case "sandbox":
      return <Terminal {...props} />;
    case "diagrams":
      return <Shapes {...props} />;
    case "actions":
      return <ShieldCheck {...props} />;
    case "email":
      return <Mail {...props} />;
    case "folder":
      return <Folder {...props} />;
    case "csv":
      return <FileSpreadsheet {...props} />;
    default:
      return <Globe {...props} />;
  }
}

export type SourceGlyphProps = ResolveSourceInput & {
  size?: number;
  muted?: boolean;
  className?: string;
};

export function SourceGlyph({
  provider,
  url,
  domain,
  filename,
  mimeType,
  size = 14,
  muted = false,
  className,
}: SourceGlyphProps) {
  const resolved = resolveSourceProvider({ provider, url, domain, filename, mimeType });
  const asset = BRAND_ASSETS.get(resolved);
  const box = { width: size, height: size };

  if (asset && MONOCHROME_MARKS.has(resolved)) {
    const mask = `url("${asset.src}") center / contain no-repeat`;
    return (
      <span
        aria-hidden="true"
        data-source-provider={resolved}
        data-source-glyph="mark"
        className={cn("inline-block shrink-0 select-none", className)}
        style={{ ...box, backgroundColor: "currentColor", WebkitMask: mask, mask, opacity: muted ? 0.6 : 1 }}
      />
    );
  }
  if (asset) {
    return (
      <img
        src={asset.src}
        alt=""
        aria-hidden="true"
        draggable={false}
        data-source-provider={resolved}
        data-source-glyph="brand"
        className={cn("inline-block shrink-0 select-none object-contain", className)}
        style={{ ...box, ...(muted ? { filter: "grayscale(1)", opacity: 0.5 } : null) }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-source-provider={resolved}
      data-source-glyph="icon"
      className={cn("inline-flex shrink-0 items-center justify-center select-none", className)}
      style={{ ...box, opacity: muted ? 0.6 : 1 }}
    >
      {nativeGlyphIcon(resolved, size)}
    </span>
  );
}

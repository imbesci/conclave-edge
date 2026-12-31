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
  Sparkles,
  Table2,
  Terminal,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { SourceBadgeSize, KnownSourceProvider } from "./source-badge-types";

const FALLBACK_ICON_PX: Record<SourceBadgeSize, number> = {
  xs: 10,
  sm: 11.5,
  md: 13.5,
};
type NativeGlyph = { Icon: LucideIcon; strokeWidth: number; tileClass: string };
const NATIVE_GLYPHS: Partial<Record<KnownSourceProvider, NativeGlyph>> = {
  bloomberg: {
    Icon: BarChart3,
    strokeWidth: 2.2,
    tileClass: "bg-[#111114] text-amber-400 ring-1 ring-inset ring-white/15",
  },
  sec: {
    Icon: Landmark,
    strokeWidth: 2.1,
    tileClass: "bg-[#172554] text-sky-200 ring-1 ring-inset ring-sky-400/25",
  },
  store1: {
    Icon: Database,
    strokeWidth: 2.1,
    tileClass: "bg-blue-500/15 text-blue-600 dark:text-blue-400 ring-1 ring-inset ring-blue-500/25",
  },
  docs: {
    Icon: BookOpen,
    strokeWidth: 2.1,
    tileClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25",
  },
  crm: {
    Icon: Users,
    strokeWidth: 2.1,
    tileClass:
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/25",
  },
  room_files: {
    Icon: FileText,
    strokeWidth: 2.1,
    tileClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25",
  },
  memory: {
    Icon: Sparkles,
    strokeWidth: 2.1,
    tileClass: "bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-inset ring-violet-500/25",
  },
  conclave: {
    Icon: Search,
    strokeWidth: 2.1,
    tileClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25",
  },
  grids: {
    Icon: Table2,
    strokeWidth: 2.1,
    tileClass: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 ring-1 ring-inset ring-indigo-500/25",
  },
  artifacts: {
    Icon: FileCode2,
    strokeWidth: 2.1,
    tileClass: "bg-blue-500/15 text-blue-700 dark:text-blue-300 ring-1 ring-inset ring-blue-500/25",
  },
  sandbox: {
    Icon: Terminal,
    strokeWidth: 2.1,
    tileClass: "bg-teal-500/15 text-teal-700 dark:text-teal-300 ring-1 ring-inset ring-teal-500/25",
  },
  diagrams: {
    Icon: Shapes,
    strokeWidth: 2.1,
    tileClass: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 ring-1 ring-inset ring-cyan-500/25",
  },
  actions: {
    Icon: Zap,
    strokeWidth: 2.1,
    tileClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25",
  },
  email: {
    Icon: Mail,
    strokeWidth: 2.1,
    tileClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25",
  },
  folder: {
    Icon: Folder,
    strokeWidth: 2.1,
    tileClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25",
  },
  csv: {
    Icon: FileSpreadsheet,
    strokeWidth: 2.1,
    tileClass:
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/25",
  },
};
const OTHER_GLYPH: NativeGlyph = {
  Icon: Globe,
  strokeWidth: 2,
  tileClass: "bg-muted text-muted-foreground ring-1 ring-inset ring-border",
};
export function renderNativeGlyph(
  provider: KnownSourceProvider,
  size: SourceBadgeSize,
): {
  node: ReactNode;
  tileClass: string;
} {
  const { Icon, strokeWidth, tileClass } = NATIVE_GLYPHS[provider] ?? OTHER_GLYPH;
  return { node: <Icon size={FALLBACK_ICON_PX[size]} strokeWidth={strokeWidth} />, tileClass };
}

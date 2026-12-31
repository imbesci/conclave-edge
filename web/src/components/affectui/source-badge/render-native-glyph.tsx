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
} from "lucide-react";
import type { ReactNode } from "react";
import type { SourceBadgeSize, KnownSourceProvider } from "./source-badge-types";

const FALLBACK_ICON_PX: Record<SourceBadgeSize, number> = {
  xs: 10,
  sm: 11.5,
  md: 13.5,
};
export function renderNativeGlyph(
  provider: KnownSourceProvider,
  size: SourceBadgeSize,
): {
  node: ReactNode;
  tileClass: string;
} {
  const px = FALLBACK_ICON_PX[size];
  switch (provider) {
    case "bloomberg":
      return {
        node: <BarChart3 size={px} strokeWidth={2.2} />,
        tileClass: "bg-[#111114] text-amber-400 ring-1 ring-inset ring-white/15",
      };
    case "sec":
      return {
        node: <Landmark size={px} strokeWidth={2.1} />,
        tileClass: "bg-[#172554] text-sky-200 ring-1 ring-inset ring-sky-400/25",
      };
    case "store1":
      return {
        node: <Database size={px} strokeWidth={2.1} />,
        tileClass: "bg-blue-500/15 text-blue-600 dark:text-blue-400 ring-1 ring-inset ring-blue-500/25",
      };
    case "docs":
      return {
        node: <BookOpen size={px} strokeWidth={2.1} />,
        tileClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25",
      };
    case "crm":
      return {
        node: <Users size={px} strokeWidth={2.1} />,
        tileClass:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/25",
      };
    case "room_files":
      return {
        node: <FileText size={px} strokeWidth={2.1} />,
        tileClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25",
      };
    case "memory":
      return {
        node: <Sparkles size={px} strokeWidth={2.1} />,
        tileClass:
          "bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-inset ring-violet-500/25",
      };
    case "conclave":
      return {
        node: <Search size={px} strokeWidth={2.1} />,
        tileClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25",
      };
    case "grids":
      return {
        node: <Table2 size={px} strokeWidth={2.1} />,
        tileClass:
          "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 ring-1 ring-inset ring-indigo-500/25",
      };
    case "artifacts":
      return {
        node: <FileCode2 size={px} strokeWidth={2.1} />,
        tileClass: "bg-blue-500/15 text-blue-700 dark:text-blue-300 ring-1 ring-inset ring-blue-500/25",
      };
    case "sandbox":
      return {
        node: <Terminal size={px} strokeWidth={2.1} />,
        tileClass: "bg-teal-500/15 text-teal-700 dark:text-teal-300 ring-1 ring-inset ring-teal-500/25",
      };
    case "diagrams":
      return {
        node: <Shapes size={px} strokeWidth={2.1} />,
        tileClass: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 ring-1 ring-inset ring-cyan-500/25",
      };
    case "actions":
      return {
        node: <Zap size={px} strokeWidth={2.1} />,
        tileClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25",
      };
    case "email":
      return {
        node: <Mail size={px} strokeWidth={2.1} />,
        tileClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25",
      };
    case "folder":
      return {
        node: <Folder size={px} strokeWidth={2.1} />,
        tileClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25",
      };
    case "csv":
      return {
        node: <FileSpreadsheet size={px} strokeWidth={2.1} />,
        tileClass:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/25",
      };
    default:
      return {
        node: <Globe size={px} strokeWidth={2} />,
        tileClass: "bg-muted text-muted-foreground ring-1 ring-inset ring-border",
      };
  }
}

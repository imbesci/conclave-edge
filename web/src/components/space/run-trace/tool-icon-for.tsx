import { SourceBadge } from "@/components/affectui/source-badge/source-badge";
import { resolveSourceProvider } from "@/components/affectui/source-badge/source-badge-helpers";
import {
  Cpu,
  Database,
  FileCode2,
  FileSearch,
  GitBranch,
  Shapes,
  ShieldCheck,
  Sparkles,
  Terminal,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";

export function toolIconFor(tool: string): ReactNode {
  const prefix = tool.split(".")[0] ?? "";
  if (tool === "sandbox.python" || tool === "sandbox.exec") {
    return <Terminal size={13} />;
  }
  if (
    tool.startsWith("sandbox.office") ||
    tool.startsWith("sandbox.render") ||
    tool.startsWith("sandbox.export") ||
    tool.startsWith("artifacts.")
  ) {
    return <FileCode2 size={13} />;
  }
  if (prefix === "diagrams") return <Shapes size={13} />;
  if (prefix === "store1") return <Database size={13} />;
  if (prefix === "crm") return <Users size={13} />;
  if (prefix === "docs" || prefix === "room_files") return <FileSearch size={13} />;
  if (prefix === "delegate") return <GitBranch size={13} />;
  if (prefix === "memory") return <Sparkles size={13} />;
  if (prefix === "actions") return <ShieldCheck size={13} />;
  if (prefix && prefix !== "sandbox" && prefix !== "skills") {
    const resolved = resolveSourceProvider({ provider: prefix });
    if (resolved !== "web") {
      return <SourceBadge provider={resolved} size="xs" className="h-[14px] w-[14px] p-[2px]" />;
    }
  }
  return <Cpu size={13} />;
}

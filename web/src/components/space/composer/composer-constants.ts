import { Code2, FileSearch, ShieldCheck, Sparkles } from "lucide-react";
import type { AgentRole } from "./composer-types";

export const MODE_ICONS: Record<AgentRole, typeof Sparkles> = {
  lead: Sparkles,
  analyst: Code2,
  researcher: FileSearch,
  reviewer: ShieldCheck,
};

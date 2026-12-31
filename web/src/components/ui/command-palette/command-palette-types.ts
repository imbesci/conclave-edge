import type { Space } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { ReactNode } from "react";

export type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaces: Space[];
  recentSpaceIds: string[];
  currentSpace?: Space | null;
  hasAdminRole: boolean;
  pendingApprovals: number;
  onNavigate: (route: AppRoute) => void;
  onSelectSpace: (spaceId: string) => void;
  onNewPersonal: () => void;
  onNewRoom: () => void;
  onOpenInbox: () => void;
  onOpenSkills: () => void;
  onOpenCompliance: () => void;
  onOpenAdmin: () => void;
  onOpenSearchPage: (opts: { q: string; spaceId?: string | null }) => void;
  onAskAgent: (prompt: string) => void;
  onAuthExpired?: () => void;
};
export type TagTone = "default" | "accent" | "warn";
export type Entry = {
  key: string;
  group: string;
  href?: string;
  icon: ReactNode;
  title: ReactNode;
  tags?: { label: string; tone?: TagTone }[];
  right?: ReactNode;
  snippet?: ReactNode;
  meta?: ReactNode;
  run: () => void;
};
export const TAG_TONE: Record<TagTone, string> = {
  default: "border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted-text)]",
  accent: "border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--accent-ink)]",
  warn: "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
};

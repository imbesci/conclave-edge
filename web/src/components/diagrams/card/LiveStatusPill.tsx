import type { DiagramLiveStatus } from "@/lib/diagrams/live-diagram";
import { cn } from "@/lib/utils";

const LIVE_DOT_CLS: Record<DiagramLiveStatus, string> = {
  connected: "bg-[#16a34a]",
  reconnecting: "bg-[#d97706]",
  paused: "bg-[#d97706]",
  revoked: "bg-[#dc2626]",
  expired: "bg-[#dc2626]",
  offline: "bg-[#64748b]",
  connecting: "bg-[#94a3b8]",
};

export function liveStatusLabel(isLatest: boolean, status: DiagramLiveStatus, compact = false): string {
  if (!isLatest) return "Historical (read-only)";
  switch (status) {
    case "connected":
      return "Live sync";
    case "reconnecting":
      return compact ? "Syncing…" : "Reconnecting…";
    case "expired":
      return "Session expired";
    case "paused":
      return "Live sync paused";
    case "revoked":
      return "Access ended";
    case "offline":
      return "Read-only";
    default:
      return compact ? "Syncing…" : "Connecting…";
  }
}

export function LiveStatusPill({
  isLatest,
  status,
  compact = false,
  hideLabelOnMobile = false,
}: {
  isLatest: boolean;
  status: DiagramLiveStatus;
  compact?: boolean;
  hideLabelOnMobile?: boolean;
}) {
  const label = liveStatusLabel(isLatest, status, compact);
  const dot = LIVE_DOT_CLS[isLatest ? status : "offline"] ?? "bg-[#94a3b8]";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[5px] rounded-full border border-[var(--line)] bg-[var(--bg)] px-2 py-0.5 text-[11.5px] text-[var(--muted-text)]",
        hideLabelOnMobile && "max-[740px]:px-1.5 max-[740px]:py-1 max-[740px]:shrink-0",
      )}
      title={`Live sync: ${label}`}
    >
      <span className={cn("size-[7px] rounded-full", dot)} />
      <span className={cn(hideLabelOnMobile && "max-[740px]:hidden")}>{label}</span>
    </span>
  );
}

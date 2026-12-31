import { SegmentedControl } from "@/components/affectui/segmented-control";
import type { AudienceMode } from "@/lib/review/review-types";
import { Bot, Users } from "lucide-react";
import type { AudienceBarProps } from "./composer-types";

export function AudienceBar({ chooseAudience, willAskAgent, audienceStatus }: AudienceBarProps) {
  return (
    <div className="audience-bar" data-testid="composer-audience-bar">
      <SegmentedControl<AudienceMode>
        size="sm"
        variant="tray"
        aria-label="Choose who receives this message"
        value={willAskAgent ? "agent" : "people"}
        onChange={(next) => chooseAudience(next)}
        options={[
          { value: "people", label: "Message people", icon: <Users size={12} /> },
          { value: "agent", label: "Ask the agent", icon: <Bot size={12} /> },
        ]}
      />
      <span
        className="audience-hint"
        data-testid="composer-audience-hint"
        title="Switch with ⇧⌘M or Ctrl+Shift+M"
      >
        {audienceStatus}
      </span>
    </div>
  );
}

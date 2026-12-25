import { AGENT_MODES } from "@/lib/agent-modes";
import type { ReviewRole as AgentRole } from "@/lib/review";

/** The mode the agent works in, as a small menu. */
export function ModeSelect({
  value,
  onChange,
  className,
  style,
  label = "Agent mode",
}: {
  value: AgentRole;
  onChange: (role: AgentRole) => void;
  className?: string;
  style?: React.CSSProperties;
  label?: string;
}) {
  return (
    <select
      aria-label={label}
      title={AGENT_MODES.find((m) => m.id === value)?.hint}
      className={className}
      style={style}
      value={value}
      onChange={(e) => onChange(e.target.value as AgentRole)}
    >
      {AGENT_MODES.map((m) => (
        <option key={m.id} value={m.id} title={m.hint}>
          {m.label}
        </option>
      ))}
    </select>
  );
}

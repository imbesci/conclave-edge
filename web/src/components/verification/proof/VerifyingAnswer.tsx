import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import { groupedCitationToSource } from "@/lib/runs/thinking/citation-sources";
import type { VerifyingAnswerProps } from "./proof-types";

export function VerifyingAnswer({ state, citedGroups, pendingCount }: VerifyingAnswerProps) {
  return (
    <ThinkingState
      status="thinking"
      title="Verifying answer"
      showTimer={false}
      variant="panel"
      collapsible={false}
      steps={[
        {
          id: "verif-claims",
          kind: citedGroups.length > 0 ? "search" : "default",
          label:
            state.total > 0 && pendingCount > 0
              ? `${state.passed} of ${state.total} verified · checking ${pendingCount} more…`
              : "Checking figures and quotes against sources…",
          announcement:
            state.total > 0 && pendingCount > 0
              ? `${state.passed} of ${state.total} verified · checking ${pendingCount} more…`
              : "Checking figures and quotes against sources",
          status: "active",
          sources: citedGroups.length > 0 ? citedGroups.map(groupedCitationToSource) : undefined,
        },
      ]}
    >
      {state.total > 0 && (
        <div className="h-1 overflow-hidden rounded-full bg-[var(--line)]">
          <div
            className="h-full rounded-full bg-[var(--brand-accent)] transition-[width] duration-[260ms]"
            style={{
              width: `${Math.max(8, Math.round(((state.total - pendingCount) / state.total) * 100))}%`,
            }}
          />
        </div>
      )}
    </ThinkingState>
  );
}

import { runsInWords } from "../divisions/divisions-helpers";
import { timeInWords } from "./platform-helpers";
import { Section, Row } from "./SettingsSection";
import type { LimitsSectionProps } from "./platform-types";

export function LimitsSection({ number }: LimitsSectionProps) {
  return (
    <Section title="Limits">
      <Row title="Longest run" about="An agent is stopped after this.">
        {number(
          "max_task_runtime_seconds",
          "Longest run",
          [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400],
          timeInWords,
        )}
      </Row>
      <Row title="Runs at once in a room" about="A division can set less, not more.">
        {number(
          "max_concurrent_tasks_per_room",
          "Runs at once in a room",
          [1, 2, 3, 5, 10, 20, 50],
          runsInWords,
        )}
      </Row>
      <Row title="Helpers at once in a run">
        {number("max_concurrent_subagents", "Helpers at once in a run", [1, 2, 3, 4, 5, 6, 8, 10], (n) =>
          n === 1 ? "1 helper" : `${n} helpers`,
        )}
      </Row>
      <Row title="Steps a helper may take" about="It has to finish within this many.">
        {number(
          "max_subagent_turns",
          "Steps a helper may take",
          [5, 10, 20, 30, 40, 60, 80],
          (n) => `${n} steps`,
        )}
      </Row>
    </Section>
  );
}

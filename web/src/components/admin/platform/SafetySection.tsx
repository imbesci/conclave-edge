import { cn } from "@/lib/utils";
import type { JSX } from "react";
import { READING_RULES } from "../divisions/divisions-types";
import { Section, Row } from "./SettingsSection";
import type { PlatformForm, Open } from "./platform-types";

export const ANSWER_CHECKS = {
  off: "Each room decides",
  on: "Check every answer",
  required: "Check before anything goes out",
} as const;
type SafetySectionProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  toolsOff: string;
  exportWords: string;
  change: (what: Open, of: string, editable: boolean) => JSX.Element;
};
export function SafetySection({ may, form, set, toolsOff, exportWords, change }: SafetySectionProps) {
  return (
    <Section title="Safety">
      <div className={cn("set-row", form.actions_frozen && "is-alert")}>
        <div className="set-text">
          <strong>Stop everything agents send out</strong>
          <span>
            For an emergency. Blocks emails and other outgoing actions in every room, whatever the approval
            rules say.
          </span>
        </div>
        <input
          type="checkbox"
          className="switch"
          aria-label="Stop everything agents send out"
          disabled={!may.safety}
          checked={form.actions_frozen}
          onChange={(e) => set("actions_frozen", e.target.checked)}
        />
      </div>
      <Row
        title="Tools agents can use"
        about={toolsOff ? `Everything except ${toolsOff}` : "Everything is on"}
      >
        {change("tools", "tools agents can use", may.safety)}
      </Row>
      <Row
        title="Text that stops an export"
        about={exportWords || "Nothing. Passwords and keys are always stopped."}
      >
        {change("export", "text that stops an export", may.safety)}
      </Row>
      <Row title="What agents may read in a room" about="A division or a room can be stricter, never looser.">
        <select
          aria-label="What agents may read in a room"
          disabled={!(may.safety || (may.models && may.relax))}
          value={form.default_label_mode}
          onChange={(e) => set("default_label_mode", e.target.value)}
        >
          {Object.entries(READING_RULES).map(([id, words]) => (
            <option key={id} value={id}>
              {words}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Answer checking" about="The least that happens in every room. A room can ask for more.">
        <select
          aria-label="Answer checking"
          disabled={!may.models}
          value={form.verification_floor}
          onChange={(e) => set("verification_floor", e.target.value)}
        >
          {Object.entries(ANSWER_CHECKS).map(([id, words]) => (
            <option key={id} value={id}>
              {words}
            </option>
          ))}
        </select>
      </Row>
    </Section>
  );
}

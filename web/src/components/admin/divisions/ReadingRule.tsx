import { AdminField } from "../shared/AdminFields";
import { type Mode, READING_RULES } from "./divisions-types";

export function ReadingRule({
  value,
  onChange,
  strictOnly,
}: {
  value: string;
  onChange: (mode: Mode) => void;
  strictOnly: boolean;
}) {
  return (
    <AdminField
      label="What agents may read in a room"
      hint={strictOnly ? "The looser rule isn’t open to you here." : undefined}
    >
      <select value={value} onChange={(e) => onChange(e.target.value as Mode)}>
        {Object.entries(READING_RULES).map(([id, words]) => (
          <option key={id} value={id} disabled={strictOnly && id === "per_person" && value !== id}>
            {words}
          </option>
        ))}
      </select>
    </AdminField>
  );
}

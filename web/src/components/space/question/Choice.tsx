import type { ReactNode } from "react";
import { Recommended } from "./RecommendedTag";

export function Choice({
  type,
  name,
  checked,
  onChange,
  disabled,
  label,
  note,
  recommended,
}: {
  type: "radio" | "checkbox";
  name: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  label: ReactNode;
  note?: string | null;
  recommended?: boolean;
}) {
  return (
    <label className="q-option">
      <input
        type={type}
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="q-option-text">
        <span className="q-option-name">
          {label} {recommended && <Recommended />}
        </span>
        {note && <span className="q-note">{note}</span>}
      </span>
    </label>
  );
}

import { Button } from "@/components/ui/Button";
import type { Skill } from "@/lib/api";
import { Sparkles, Wand2 } from "lucide-react";
import type { Dispatch, SetStateAction, RefObject } from "react";

type SkillRunnerBarProps = {
  activeSkill: Skill;
  setActiveSkill: Dispatch<SetStateAction<Skill | null>>;
  skillValues: Record<string, string>;
  setSkillValues: Dispatch<SetStateAction<Record<string, string>>>;
  skillNote: string;
  setSkillNote: Dispatch<SetStateAction<string>>;
  skillFormRef: RefObject<HTMLFormElement | null>;
  runningSkill: boolean;
  submitActiveSkill: (e: React.FormEvent) => Promise<void>;
};
export function SkillRunnerBar({
  activeSkill,
  setActiveSkill,
  skillValues,
  setSkillValues,
  skillNote,
  setSkillNote,
  skillFormRef,
  runningSkill,
  submitActiveSkill,
}: SkillRunnerBarProps) {
  return (
    <form ref={skillFormRef} className="skill-runner-bar" onSubmit={(e) => void submitActiveSkill(e)}>
      <div className="skill-runner-head">
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Wand2 size={14} className="text-blue-500" />
          <strong>/{activeSkill.slug}</strong>
          <span className="lbl">{activeSkill.name}</span>
        </div>
        <button type="button" className="link-btn" onClick={() => setActiveSkill(null)}>
          Cancel
        </button>
      </div>
      <div className="skill-runner-fields">
        {activeSkill.parameters.map((p) => (
          <label key={p.name} className="skill-runner-field">
            <span className="lbl">
              {p.label || p.name}
              {p.required ? " *" : ""}
            </span>
            {p.type === "select" && p.options?.length ? (
              <select
                value={skillValues[p.name] ?? ""}
                required={p.required}
                onChange={(e) => setSkillValues((v) => ({ ...v, [p.name]: e.target.value }))}
              >
                <option value="">Choose…</option>
                {p.options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={p.type === "number" ? "number" : "text"}
                required={p.required}
                placeholder={p.placeholder ?? ""}
                value={skillValues[p.name] ?? ""}
                onChange={(e) => setSkillValues((v) => ({ ...v, [p.name]: e.target.value }))}
              />
            )}
          </label>
        ))}
        <label className="skill-runner-field">
          <span className="lbl">Extra instruction (optional)</span>
          <input
            value={skillNote}
            onChange={(e) => setSkillNote(e.target.value)}
            placeholder="Anything else it should know…"
          />
        </label>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button type="submit" size="sm" variant="accent" disabled={runningSkill}>
          <Sparkles size={13} />
          {runningSkill ? "Starting…" : `Use /${activeSkill.slug}`}
        </Button>
      </div>
    </form>
  );
}

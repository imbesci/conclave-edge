import { modeLabel } from "@/lib/agents/agent-modes";
import type { Skill } from "@/lib/api";
import { Trash2 } from "lucide-react";
import type { RefObject } from "react";
import { Button } from "../ui/Button";
import { useSkillEditor } from "./useSkillEditor";

type SkillCardsProps = {
  gridRef: RefObject<HTMLDivElement | null>;
  highlightedSkillId: string | null;
  filtered: Skill[];
  skillEditor: ReturnType<typeof useSkillEditor>;
  openUse: (sk: Skill) => void;
};
export function SkillCards({ gridRef, highlightedSkillId, filtered, skillEditor, openUse }: SkillCardsProps) {
  const { openEdit, deleteSkill, spacesFor } = skillEditor;

  return (
    <div ref={gridRef} className="cards-grid">
      {filtered.map((sk) => (
        <div
          key={sk.skill_id}
          data-skill-id={sk.skill_id}
          data-highlighted={highlightedSkillId === sk.skill_id ? "true" : undefined}
          className={highlightedSkillId === sk.skill_id ? "skill-card is-search-focus" : "skill-card"}
        >
          <div className="skill-card-title">{sk.name}</div>
          <div className="skill-card-meta">
            <code>/{sk.slug}</code>
            {[
              sk.scope !== "global" && sk.scope,
              sk.preferred_role !== "lead" && modeLabel(sk.preferred_role),
              !sk.enabled && "Off",
            ]
              .filter(Boolean)
              .map((t) => (
                <span key={String(t)}>{t}</span>
              ))}
          </div>
          {sk.agent_made_for && (
            <p className="skill-card-asks">
              Written by an agent for {sk.agent_made_for}.{!sk.enabled && " Read it before you turn it on."}
            </p>
          )}
          {sk.description && <p className="skill-card-desc">{sk.description}</p>}
          {sk.parameters.length > 0 && (
            <p className="skill-card-asks">
              Asks for {sk.parameters.map((p) => (p.required ? p.name : `${p.name} (optional)`)).join(", ")}
            </p>
          )}

          <div className="skill-card-foot">
            <Button
              size="sm"
              variant="outline"
              disabled={!sk.enabled || spacesFor(sk).length === 0}
              title={
                sk.enabled && spacesFor(sk).length === 0
                  ? "You have no open space where this skill can be used"
                  : undefined
              }
              onClick={() => openUse(sk)}
            >
              Use
            </Button>
            {sk.can_manage && (
              <div style={{ display: "flex", gap: 4 }}>
                <Button size="sm" variant="ghost" onClick={() => openEdit(sk)}>
                  {sk.agent_made_for && !sk.enabled ? "Review" : "Edit"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void deleteSkill(sk)}>
                  <Trash2 size={12} />
                </Button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

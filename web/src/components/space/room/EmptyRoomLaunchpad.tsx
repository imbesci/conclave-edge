import { modeLabel } from "@/lib/agents/agent-modes";
import type { SpaceDetail, Skill } from "@/lib/api";
import { Code2, FileSearch, Sparkles, Wand2, ArrowRight } from "lucide-react";
import type { RefObject } from "react";
import type { SpaceComposerHandle, AgentRole } from "../composer/composer-types";
import { ConclaveMark } from "@/components/ui/ConclaveMark";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";

type EmptyRoomLaunchpadProps = {
  space: SpaceDetail;
  composerRef: RefObject<SpaceComposerHandle | null>;
  starters: { title: string; subtitle: string; role: AgentRole; prompt: string }[];
  enabledSkills: Skill[];
};
export function EmptyRoomLaunchpad({ space, composerRef, starters, enabledSkills }: EmptyRoomLaunchpadProps) {
  return (
    <div className="launchpad tactile-launchpad">
      <div className="tactile-launchpad-hero">
        <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
          <ConclaveMark size={14} className="text-foreground" />
          <span>
            {space.kind === "personal"
              ? "Personal Workspace"
              : space.kind === "division"
                ? "Division Space"
                : `Shared Space · ${space.people.length} member${space.people.length === 1 ? "" : "s"}`}
          </span>
        </div>
        <h2 className="m-0 text-[26px] font-medium tracking-[-0.03em] text-foreground">{space.name}</h2>
      </div>

      <div className="tactile-starter-list">
        {starters.map((st) => (
          <button
            key={st.title}
            type="button"
            className="tactile-starter-row group"
            onClick={() => composerRef.current?.setPromptAndFocus(st.prompt, st.role)}
          >
            <span className="tactile-starter-role">
              {st.role === "analyst" ? (
                <Code2 size={13} />
              ) : st.role === "researcher" ? (
                <FileSearch size={13} />
              ) : (
                <Sparkles size={13} />
              )}
              <span>{modeLabel(st.role)}</span>
            </span>
            <span className="tactile-starter-copy">
              <strong>{st.title}</strong>
              <span>{st.subtitle}</span>
            </span>
            <ArrowRight size={14} className="tactile-starter-arrow" aria-hidden="true" />
          </button>
        ))}
      </div>

      {enabledSkills.length > 0 && (
        <div className="mt-1 flex w-full flex-col gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">
            <Wand2 size={11} /> Quick skills
          </span>
          <Suggestions className="justify-start">
            {enabledSkills.map((sk) => (
              <Suggestion
                key={sk.skill_id}
                suggestion={`/${sk.slug} `}
                onClick={(s) => composerRef.current?.setPromptAndFocus(s)}
              >
                <span className="font-mono text-foreground">/{sk.slug}</span>
                <span className="text-muted-foreground">{sk.name}</span>
              </Suggestion>
            ))}
          </Suggestions>
        </div>
      )}
    </div>
  );
}

import { Badge } from "@/components/ui/Badge";
import { modeLabel } from "@/lib/agents/agent-modes";
import type { SpaceDetail, Skill } from "@/lib/api";
import { Code2, FileSearch, ShieldCheck, Sparkles, Wand2 } from "lucide-react";
import type { RefObject } from "react";
import type { SpaceComposerHandle, AgentRole } from "../composer/composer-types";

type EmptyRoomLaunchpadProps = {
  space: SpaceDetail;
  composerRef: RefObject<SpaceComposerHandle | null>;
  starters: { title: string; subtitle: string; role: AgentRole; prompt: string }[];
  enabledSkills: Skill[];
};
export function EmptyRoomLaunchpad({ space, composerRef, starters, enabledSkills }: EmptyRoomLaunchpadProps) {
  return (
    <div className="launchpad">
      <div className="launchpad-hero">
        <div className="launchpad-badge">
          <ShieldCheck size={13} />
          <span>
            {space.kind === "personal"
              ? "Personal agent workspace · Scoped to your entitlements"
              : space.kind === "division"
                ? "Division space"
                : `Shared space · ${space.people.length} member${space.people.length === 1 ? "" : "s"}`}
          </span>
        </div>
        <h2>What should the agent tackle in {space.name}?</h2>
        <p className="lbl">
          Start with one of these, ask your own question below, or drop files onto this window.
        </p>
      </div>

      <div className="launchpad-grid">
        {starters.map((st) => (
          <button
            key={st.title}
            type="button"
            className="launchpad-card"
            onClick={() => composerRef.current?.setPromptAndFocus(st.prompt, st.role)}
          >
            <div className="launchpad-card-top">
              <Badge variant="accent">{modeLabel(st.role)}</Badge>
              {st.role === "analyst" ? (
                <Code2 size={14} className="text-muted-foreground" />
              ) : st.role === "researcher" ? (
                <FileSearch size={14} className="text-muted-foreground" />
              ) : (
                <Sparkles size={14} className="text-muted-foreground" />
              )}
            </div>
            <div className="launchpad-card-title">{st.title}</div>
            <div className="launchpad-card-sub">{st.subtitle}</div>
          </button>
        ))}
      </div>

      {enabledSkills.length > 0 && (
        <div className="launchpad-skills">
          <span className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <Wand2 size={12} /> Quick skills:
          </span>
          {enabledSkills.map((sk) => (
            <button
              key={sk.skill_id}
              type="button"
              className="chip"
              onClick={() => composerRef.current?.setPromptAndFocus(`/${sk.slug} `)}
            >
              /{sk.slug}
              <span className="lbl">{sk.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

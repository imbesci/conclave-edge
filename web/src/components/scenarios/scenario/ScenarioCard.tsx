import { Calculator, ExternalLink } from "lucide-react";

import type { Artifact } from "@/lib/api";
import { navigateToScenario } from "@/lib/calculators/scenarios-api";
import { type ScenarioHeadline } from "@/lib/calculators/scenario-types";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { HeadlineMetrics } from "../shared/HeadlineMetrics";

export function ScenarioChatCard({
  artifact,
  removed = false,
  onInspectDetails,
}: {
  artifact: Artifact;
  removed?: boolean;
  onInspectDetails?: (artifactId: string) => void;
}) {
  const headline = Array.isArray(artifact.meta?.headline)
    ? (artifact.meta.headline as ScenarioHeadline[])
    : [];
  const description = typeof artifact.meta?.description === "string" ? artifact.meta.description : "";

  if (removed) {
    return (
      <div
        className="mt-2.5 border border-[var(--line)] rounded-xl bg-[var(--surface-subtle)] px-[15px] py-[11px] flex items-center justify-between gap-2.5 flex-wrap max-w-[640px] opacity-80"
        data-testid="scenario-chat-card"
        data-removed="true"
      >
        <div className="flex items-center gap-[9px] min-w-0 flex-[1_1_220px]">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[var(--card)] text-[var(--muted-text)] border border-[var(--line)] flex-none">
            <Calculator size={14} aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <strong className="text-sm [overflow-wrap:anywhere] text-[var(--muted-text)]">
                {artifact.title || artifact.name}
              </strong>
              {artifact.version ? (
                <Badge
                  variant="outline"
                  className="shrink-0 whitespace-nowrap"
                >{`v${artifact.version}`}</Badge>
              ) : null}
            </div>
          </div>
        </div>
        <Badge variant="outline" className="shrink-0">
          Removed from this room
        </Badge>
      </div>
    );
  }

  return (
    <div
      className="mt-2.5 border border-[var(--line)] rounded-xl bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)] flex flex-col gap-2.5 max-w-[640px]"
      data-testid="scenario-chat-card"
    >
      <div className="flex items-start justify-between gap-2.5 flex-wrap">
        <div className="flex items-start gap-[9px] min-w-0 flex-[1_1_220px]">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[var(--accent-bg)] text-[var(--brand-accent)] border border-[var(--accent-line)] flex-none mt-px">
            <Calculator size={14} aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <strong className="text-sm [overflow-wrap:anywhere]">{artifact.title || artifact.name}</strong>
              {artifact.version ? (
                <Badge
                  variant="outline"
                  className="shrink-0 whitespace-nowrap"
                >{`v${artifact.version}`}</Badge>
              ) : null}
            </div>
            {description && (
              <div className="lbl mt-0.5 leading-[1.4]">
                {description.length > 140 ? `${description.slice(0, 140)}…` : description}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onInspectDetails && (
            <Button size="sm" variant="ghost" onClick={() => onInspectDetails(artifact.artifact_id)}>
              Details
            </Button>
          )}
          <Button size="sm" variant="accent" onClick={() => navigateToScenario(artifact.artifact_id)}>
            <ExternalLink size={12} /> Open calculator
          </Button>
        </div>
      </div>

      <HeadlineMetrics items={headline} max={4} colorGood />
    </div>
  );
}

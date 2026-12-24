import { Calculator, ExternalLink } from "lucide-react";

import type { Artifact } from "@/lib/api";
import { navigateToScenario, type ScenarioHeadline } from "@/lib/scenarios";
import { cn } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

import "./scenarios.css";

export function ScenarioChatCard({
  artifact,
  onInspectDetails,
}: {
  artifact: Artifact;
  onInspectDetails?: (artifactId: string) => void;
}) {
  const headline = Array.isArray(artifact.meta?.headline)
    ? (artifact.meta.headline as ScenarioHeadline[])
    : [];
  const description = typeof artifact.meta?.description === "string" ? artifact.meta.description : "";

  return (
    <div className="sc-chat-card" data-testid="scenario-chat-card">
      <div className="sc-chat-card-head">
        <div style={{ display: "flex", alignItems: "flex-start", gap: 9, minWidth: 0, flex: "1 1 220px" }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 28,
              height: 28,
              borderRadius: 8,
              background: "var(--accent-bg)",
              color: "var(--brand-accent)",
              border: "1px solid var(--accent-line)",
              flex: "none",
              marginTop: 1,
            }}
          >
            <Calculator size={14} aria-hidden />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <strong style={{ fontSize: 14, overflowWrap: "anywhere" }}>
                {artifact.title || artifact.name}
              </strong>
              {artifact.version ? <Badge variant="outline" className="shrink-0 whitespace-nowrap">{`v${artifact.version}`}</Badge> : null}
            </div>
            {description && (
              <div className="lbl" style={{ marginTop: 2, lineHeight: 1.4 }}>
                {description.length > 140 ? `${description.slice(0, 140)}…` : description}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {onInspectDetails && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onInspectDetails(artifact.artifact_id)}
            >
              Details
            </Button>
          )}
          <Button
            size="sm"
            variant="accent"
            onClick={() => navigateToScenario(artifact.artifact_id)}
          >
            <ExternalLink size={12} />
            Open calculator
          </Button>
        </div>
      </div>

      {headline.length > 0 && (
        <div className="sc-chat-metrics">
          {headline.slice(0, 4).map((m, i) => (
            <div
              key={`${m.label}-${i}`}
              className={cn("sc-chat-metric", m.tone && `tone-${m.tone}`)}
            >
              <div className="lbl" style={{ fontSize: 11, overflowWrap: "anywhere" }}>
                {m.label}
              </div>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 650,
                  fontVariantNumeric: "tabular-nums",
                  marginTop: 2,
                  color:
                    m.tone === "good"
                      ? "var(--ok-ink)"
                      : m.tone === "bad"
                        ? "var(--alert-ink)"
                        : "var(--text)",
                }}
              >
                {m.text}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

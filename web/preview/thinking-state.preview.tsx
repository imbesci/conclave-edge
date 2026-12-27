import { Moon, Play, RotateCcw, Sun } from "lucide-react";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./preview.css";
import {
  ThinkingState,
  type ThinkingSource,
  type ThinkingStateStatus,
  type ThinkingStateVariant,
  type ThinkingStep,
} from "@/components/affectui/thinking-state";

/* ---------- Reference Demo Data ---------- */

const OFFSITE_SOURCES: ThinkingSource[] = [
  {
    id: "slack-1",
    provider: "slack",
    providerName: "Slack",
    title: "#team-offsite",
    meta: "24 messages · Lisbon venue thread",
  },
  {
    id: "x-1",
    provider: "x",
    providerName: "X",
    title: "@lisbonguide",
    meta: "Local transit & boutique hotels thread",
  },
  {
    id: "notion-1",
    provider: "notion",
    providerName: "Notion",
    title: "Offsite plan",
    meta: "Updated 2h ago · Team Wiki",
  },
  {
    id: "wiki-1",
    provider: "wikipedia",
    providerName: "Wikipedia",
    title: "Lisbon",
    url: "https://en.wikipedia.org/wiki/Lisbon",
    meta: "Climate, neighborhoods & airport rail",
  },
  {
    id: "gcal-1",
    provider: "google-calendar",
    providerName: "Calendar",
    title: "Team calendar",
    meta: "Oct 14–17 availability check",
  },
  {
    id: "gmail-1",
    provider: "gmail",
    providerName: "Gmail",
    title: "Group flight quotes",
    meta: "TAP Air Portugal · 14 seats",
  },
  {
    id: "gdrive-1",
    provider: "google-drive",
    providerName: "Drive",
    title: "Q4 Offsite Budget.xlsx",
    meta: "Finance approved cap",
  },
];

const REFERENCE_STEPS: ThinkingStep[] = [
  {
    id: "searched",
    kind: "search",
    label: "Searched",
    status: "done",
    sources: OFFSITE_SOURCES,
  },
  {
    id: "reading",
    label: "Reading 7 sources about the trip",
    status: "done",
  },
  {
    id: "comparing",
    label: "Comparing flights and hotels",
    status: "done",
  },
  {
    id: "calendar",
    label: "Checking dates against the team calendar",
    status: "done",
  },
  {
    id: "drafting",
    label: "Drafting the offsite agenda",
    status: "active",
  },
];

/* ---------- Conclave Enterprise Demo Data ---------- */

const ENTERPRISE_SOURCES: ThinkingSource[] = [
  {
    id: "sp-1",
    provider: "sharepoint",
    providerName: "SharePoint",
    title: "Project Atlas CIM.pdf",
    meta: "Data Room · 84 pages",
  },
  {
    id: "xl-1",
    provider: "excel",
    providerName: "Excel",
    title: "Q4_LBO_Model_v7.xlsx",
    meta: "Sponsor case & debt schedule",
  },
  {
    id: "teams-1",
    provider: "teams",
    providerName: "Teams",
    title: "#ic-credit-committee",
    meta: "Latest diligence notes",
  },
  {
    id: "sf-1",
    provider: "snowflake",
    providerName: "Snowflake",
    title: "cohort_retention_q4",
    meta: "14,820 rows queried",
  },
  {
    id: "wh-1",
    provider: "store1",
    providerName: "Warehouse",
    title: "Northwind Credit Exposure",
    meta: "Internal risk ledger",
  },
  {
    id: "bbg-1",
    provider: "bloomberg",
    providerName: "Bloomberg",
    title: "IG Tech Spreads",
    meta: "OAS 5Y benchmark",
  },
  {
    id: "crm-1",
    provider: "crm",
    providerName: "Client Notes",
    title: "CFO Management Call",
    meta: "Dec 18 transcript",
  },
  {
    id: "sec-1",
    provider: "sec",
    providerName: "SEC EDGAR",
    title: "10-K FY2025 Filing",
    meta: "Item 7 MD&A",
  },
];

const ENTERPRISE_STEPS: ThinkingStep[] = [
  {
    id: "ent-search",
    kind: "search",
    label: "Searched",
    status: "done",
    sources: ENTERPRISE_SOURCES,
  },
  {
    id: "ent-reconcile",
    label: "Reconciling EBITDA adjustments across 8 sources",
    status: "done",
  },
  {
    id: "ent-covenants",
    label: "Stress-testing net leverage covenants in Python",
    status: "done",
  },
  {
    id: "ent-memo",
    label: "Drafting the IC credit committee summary",
    status: "active",
  },
];

/* ---------- Live Playback Choreography (for Interactive & GIF Recording) ---------- */

type Stage = {
  atMs: number;
  elapsed: number;
  status: ThinkingStateStatus;
  steps: ThinkingStep[];
  expandSources?: boolean;
};

const LIVE_STAGES: Stage[] = [
  {
    atMs: 0,
    elapsed: 1,
    status: "thinking",
    steps: [{ id: "searched", kind: "search", label: "Searching sources", status: "active", sources: [] }],
  },
  {
    atMs: 650,
    elapsed: 2,
    status: "thinking",
    steps: [
      {
        id: "searched",
        kind: "search",
        label: "Searching",
        status: "active",
        sources: OFFSITE_SOURCES.slice(0, 1),
      },
    ],
  },
  {
    atMs: 1100,
    elapsed: 2,
    status: "thinking",
    steps: [
      {
        id: "searched",
        kind: "search",
        label: "Searching",
        status: "active",
        sources: OFFSITE_SOURCES.slice(0, 2),
      },
    ],
  },
  {
    atMs: 1550,
    elapsed: 3,
    status: "thinking",
    steps: [
      {
        id: "searched",
        kind: "search",
        label: "Searching",
        status: "active",
        sources: OFFSITE_SOURCES.slice(0, 3),
      },
    ],
  },
  {
    atMs: 2000,
    elapsed: 3,
    status: "thinking",
    steps: [
      {
        id: "searched",
        kind: "search",
        label: "Searched",
        status: "done",
        sources: OFFSITE_SOURCES,
      },
      { id: "reading", label: "Reading 7 sources about the trip", status: "active" },
    ],
  },
  {
    atMs: 3100,
    elapsed: 4,
    status: "thinking",
    steps: [
      { id: "searched", kind: "search", label: "Searched", status: "done", sources: OFFSITE_SOURCES },
      { id: "reading", label: "Reading 7 sources about the trip", status: "done" },
      { id: "comparing", label: "Comparing flights and hotels", status: "active" },
    ],
  },
  {
    atMs: 4200,
    elapsed: 6,
    status: "thinking",
    steps: [
      { id: "searched", kind: "search", label: "Searched", status: "done", sources: OFFSITE_SOURCES },
      { id: "reading", label: "Reading 7 sources about the trip", status: "done" },
      { id: "comparing", label: "Comparing flights and hotels", status: "done" },
      { id: "calendar", label: "Checking dates against the team calendar", status: "active" },
    ],
  },
  {
    atMs: 5300,
    elapsed: 7,
    status: "thinking",
    steps: REFERENCE_STEPS,
  },
  {
    atMs: 7400,
    elapsed: 8,
    status: "thinking",
    steps: REFERENCE_STEPS,
    expandSources: true,
  },
  {
    atMs: 9100,
    elapsed: 9,
    status: "done",
    steps: REFERENCE_STEPS.map((s) => ({ ...s, status: "done" })),
    expandSources: true,
  },
];

function LiveAnimatedCard({
  autoPlay = true,
  loop = false,
  useLiveClock = false,
  variant = "minimal",
  onSourceClick,
}: {
  autoPlay?: boolean;
  loop?: boolean;
  useLiveClock?: boolean;
  variant?: ThinkingStateVariant;
  onSourceClick?: (src: ThinkingSource) => void;
}) {
  const [stageIdx, setStageIdx] = useState(0);
  const [runKey, setRunKey] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!autoPlay) return;
    const timers: number[] = [];
    for (let i = 1; i < LIVE_STAGES.length; i++) {
      const stage = LIVE_STAGES[i]!;
      timers.push(
        window.setTimeout(() => {
          setStageIdx(i);
          if (stage.expandSources && !LIVE_STAGES[i - 1]?.expandSources) {
            timers.push(
              window.setTimeout(() => {
                const moreBtn = Array.from(cardRef.current?.querySelectorAll("button") ?? []).find((b) =>
                  b.textContent?.includes("more"),
                );
                if (moreBtn) moreBtn.click();
              }, 80),
            );
          }
        }, stage.atMs),
      );
    }
    if (loop) {
      timers.push(
        window.setTimeout(() => {
          setStageIdx(0);
          setRunKey((k) => k + 1);
        }, 11200),
      );
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [autoPlay, loop, runKey]);

  const stage = LIVE_STAGES[stageIdx] ?? LIVE_STAGES[0]!;

  return (
    <div ref={cardRef} key={runKey} className="w-full">
      <ThinkingState
        status={stage.status}
        title="Thinking"
        doneLabel="Thought"
        elapsedSeconds={useLiveClock ? undefined : stage.elapsed}
        steps={stage.steps}
        variant={variant}
        maxVisibleSources={4}
        onSourceClick={onSourceClick ? (src) => onSourceClick(src) : undefined}
      />
    </div>
  );
}

/* ---------- Dedicated Capture Modes + Full Interactive Playground ---------- */

function CaptureReferenceDark() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);
  return (
    <div className="min-h-screen w-full bg-[#151517] flex items-center justify-center p-10">
      <div className="w-[540px] rounded-2xl border border-white/[0.06] bg-[#1a1a1d] px-9 py-8 shadow-2xl">
        <ThinkingState
          status="thinking"
          title="Thinking"
          elapsedSeconds={7}
          steps={REFERENCE_STEPS}
          variant="minimal"
          maxVisibleSources={4}
          onSourceClick={() => {}}
        />
      </div>
    </div>
  );
}

function CaptureLiveAction() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);
  return (
    <div className="min-h-screen w-full bg-[#151517] flex items-center justify-center p-8">
      <div className="w-[560px] min-h-[430px] rounded-2xl border border-white/[0.06] bg-[#1a1a1d] px-9 py-8 shadow-2xl">
        <LiveAnimatedCard autoPlay loop={false} variant="minimal" onSourceClick={() => {}} />
      </div>
    </div>
  );
}

function CaptureStylesAndThemes() {
  useEffect(() => {
    document.documentElement.classList.remove("dark");
  }, []);
  return (
    <div className="min-h-screen w-full bg-[#f4f3ef] p-10 flex items-center justify-center">
      <div className="w-[980px] grid grid-cols-2 gap-6">
        <div className="rounded-2xl border border-[#e6e4de] bg-[#faf9f6] p-7 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Light · Minimal (Active)
            </span>
            <span className="rounded-full bg-zinc-200/70 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
              variant="minimal"
            </span>
          </div>
          <ThinkingState
            status="thinking"
            elapsedSeconds={7}
            steps={REFERENCE_STEPS}
            variant="minimal"
            onSourceClick={() => {}}
          />
        </div>

        <div className="rounded-2xl border border-[#e6e4de] bg-[#faf9f6] p-7 shadow-sm flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Light · Panel (Conclave Enterprise)
            </span>
            <span className="rounded-full bg-zinc-200/70 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
              variant="panel"
            </span>
          </div>
          <ThinkingState
            status="thinking"
            elapsedSeconds={11}
            steps={ENTERPRISE_STEPS}
            variant="panel"
            onSourceClick={() => {}}
          />
          <ThinkingState
            status="done"
            doneLabel="Thought"
            durationMs={14000}
            steps={ENTERPRISE_STEPS.map((s) => ({ ...s, status: "done" }))}
            variant="panel"
            defaultOpen={false}
          />
        </div>

        <div className="dark rounded-2xl border border-white/[0.08] bg-[#141418] p-7 shadow-xl text-foreground">
          <div className="mb-4 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Dark · Minimal (Conclave Enterprise)
            </span>
            <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-medium text-zinc-300">
              8 sources
            </span>
          </div>
          <ThinkingState
            status="thinking"
            elapsedSeconds={11}
            steps={ENTERPRISE_STEPS}
            variant="minimal"
            onSourceClick={() => {}}
          />
        </div>

        <div className="dark rounded-2xl border border-white/[0.08] bg-[#141418] p-7 shadow-xl text-foreground flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Dark · Panel & Completed States
            </span>
            <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-medium text-zinc-300">
              variant="panel"
            </span>
          </div>
          <ThinkingState
            status="done"
            doneLabel="Thought"
            durationMs={9000}
            steps={REFERENCE_STEPS.map((s) => ({ ...s, status: "done" }))}
            variant="panel"
            defaultOpen={false}
          />
          <ThinkingState
            status="thinking"
            elapsedSeconds={7}
            steps={REFERENCE_STEPS.slice(0, 3).map((s, i) =>
              i === 2 ? { ...s, status: "active" } : s,
            )}
            variant="panel"
            onSourceClick={() => {}}
          />
        </div>
      </div>
    </div>
  );
}

function InteractivePlayground() {
  const [dark, setDark] = useState(true);
  const [variant, setVariant] = useState<ThinkingStateVariant>("minimal");
  const [replaySeed, setReplaySeed] = useState(0);
  const [lastClicked, setLastClicked] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  return (
    <div className="min-h-screen w-full bg-background text-foreground px-6 py-10">
      <div className="mx-auto max-w-4xl flex flex-col gap-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
          <div>
            <h1 className="m-0 text-lg font-semibold tracking-tight">ThinkingState — Isolated Preview</h1>
            <p className="m-0 mt-1 text-[13px] text-muted-foreground">
              Dynamic, minimalistic, reusable thinking &amp; source visualization with self-hosted brand assets.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn small"
              onClick={() => setVariant((v) => (v === "minimal" ? "panel" : "minimal"))}
            >
              Style: {variant}
            </button>
            <button type="button" className="btn small" onClick={() => setReplaySeed((s) => s + 1)}>
              <RotateCcw size={13} />
              Replay live
            </button>
            <button type="button" className="btn small" onClick={() => setDark((d) => !d)}>
              {dark ? <Sun size={13} /> : <Moon size={13} />}
              {dark ? "Light" : "Dark"}
            </button>
          </div>
        </header>

        {lastClicked && (
          <div className="rounded-lg border border-border bg-card px-3.5 py-2 text-[12.5px] text-muted-foreground">
            Clicked source: <span className="font-medium text-foreground">{lastClicked}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card/60 p-6">
            <div className="mb-4 flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Play size={12} />
              Live Dynamic Playback (Real Clock)
            </div>
            <LiveAnimatedCard
              key={replaySeed}
              autoPlay
              loop
              useLiveClock
              variant={variant}
              onSourceClick={(s) => setLastClicked(`${s.providerName ? `${s.providerName} – ` : ""}${s.title}`)}
            />
          </div>

          <div className="rounded-2xl border border-border bg-card/60 p-6 flex flex-col gap-6">
            <div>
              <div className="mb-4 text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                Conclave Enterprise Multi-Source
              </div>
              <ThinkingState
                status="thinking"
                elapsedSeconds={11}
                steps={ENTERPRISE_STEPS}
                variant={variant}
                onSourceClick={(s) => setLastClicked(`${s.providerName ? `${s.providerName} – ` : ""}${s.title}`)}
              />
            </div>

            <div className="border-t border-border pt-4">
              <div className="mb-3 text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                Error &amp; External Link States
              </div>
              <ThinkingState
                status="error"
                durationMs={4000}
                variant={variant}
                steps={[
                  {
                    id: "err-search",
                    kind: "search",
                    label: "Searched",
                    status: "done",
                    sources: [OFFSITE_SOURCES[3]!],
                  },
                  {
                    id: "err-step",
                    label: "Warehouse query timed out",
                    status: "error",
                    detail: "Connection reset after 4s · retry available",
                  },
                ]}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function mountThinkingStatePreview(): void {
  const rootEl = document.getElementById("root");
  if (!rootEl) return;
  const mode = new URLSearchParams(window.location.search).get("mode");
  createRoot(rootEl).render(
    <StrictMode>
      {mode === "reference-dark" ? (
        <CaptureReferenceDark />
      ) : mode === "live-action" ? (
        <CaptureLiveAction />
      ) : mode === "showcase" ? (
        <CaptureStylesAndThemes />
      ) : (
        <InteractivePlayground />
      )}
    </StrictMode>,
  );
}

mountThinkingStatePreview();

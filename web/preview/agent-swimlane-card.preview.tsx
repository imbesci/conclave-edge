import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Cpu,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
} from "lucide-react";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./agent-swimlane-card.css";
import {
  AgentSwimlaneCard,
  type SwimlaneAgent,
  type SwimlaneHandoff,
  type SwimlaneTask,
} from "@/components/affectui/agent-swimlane-card";

/* ============================================================================
   1. Reference Scenario ("Pricing Page")
   ============================================================================ */

const PRICING_LANES: SwimlaneAgent[] = [
  { id: "orchestrator", name: "Orchestrator", tone: "blue", glyph: "plus" },
  { id: "builder", name: "Builder", tone: "purple", glyph: "bridge" },
  { id: "reviewer", name: "Reviewer", tone: "emerald", glyph: "funnel" },
];

const PRICING_TASKS: SwimlaneTask[] = [
  { id: "plan", laneId: "orchestrator", label: "Plan issue", start: 0.4, end: 5.5 },
  {
    id: "build",
    laneId: "builder",
    label: "Build pricing page",
    start: 7.0,
    end: 17.6,
    source: "github",
  },
  {
    id: "compare",
    laneId: "reviewer",
    label: "Compare design",
    start: 11.7,
    end: 20.6,
    source: "figma",
  },
  {
    id: "ship",
    laneId: "orchestrator",
    label: "Ship preview",
    start: 22.1,
    end: 27.6,
    source: "vercel",
  },
];

const PRICING_HANDOFFS: SwimlaneHandoff[] = [
  { id: "h1", fromTaskId: "plan", toTaskId: "build" },
  { id: "h2", fromTaskId: "build", toTaskId: "compare", sourceAnchor: "bottom", atTime: 11.0 },
  { id: "h3", fromTaskId: "build", toTaskId: "ship" },
  { id: "h4", fromTaskId: "compare", toTaskId: "ship" },
];

const PRICING_DURATION = 28.0;

/* ============================================================================
   2. 5-Lane Fan-Out / Fan-In Workflow
   ============================================================================ */

const DILIGENCE_LANES: SwimlaneAgent[] = [
  { id: "lead", name: "Deal Lead", tone: "blue", glyph: "plus" },
  { id: "sql", name: "Warehouse", tone: "cyan", glyph: "diamond", parentId: "lead" },
  { id: "model", name: "LBO Modeler", tone: "purple", glyph: "bridge", parentId: "lead" },
  { id: "legal", name: "Covenants", tone: "amber", glyph: "corners", parentId: "lead" },
  { id: "qa", name: "Verifier", tone: "emerald", glyph: "funnel", parentId: "lead" },
];

const DILIGENCE_TASKS: SwimlaneTask[] = [
  { id: "scope", laneId: "lead", label: "Parse IC brief", start: 0.4, end: 4.6, source: "sharepoint" },
  { id: "query", laneId: "sql", label: "Cohort retention", start: 5.5, end: 13.8, source: "snowflake" },
  { id: "lbo", laneId: "model", label: "Update LBO tabs", start: 6.2, end: 16.5, source: "excel" },
  { id: "cov", laneId: "legal", label: "Check covenants", start: 10.2, end: 17.8, source: "pdf" },
  { id: "verify", laneId: "qa", label: "Audit citations", start: 18.6, end: 24.4, source: "python" },
  { id: "publish", laneId: "lead", label: "Publish IC memo", start: 25.4, end: 30.2, source: "slack" },
];

const DILIGENCE_HANDOFFS: SwimlaneHandoff[] = [
  { fromTaskId: "scope", toTaskId: "query" },
  { fromTaskId: "scope", toTaskId: "lbo" },
  { fromTaskId: "lbo", toTaskId: "cov", sourceAnchor: "bottom", atTime: 9.6 },
  { fromTaskId: "query", toTaskId: "verify" },
  { fromTaskId: "lbo", toTaskId: "verify" },
  { fromTaskId: "cov", toTaskId: "verify" },
  { fromTaskId: "verify", toTaskId: "publish" },
];

/* ============================================================================
   3. Error + Recovery Workflow (Custom Metrics & Tone Progress)
   ============================================================================ */

const RECOVERY_LANES: SwimlaneAgent[] = [
  { id: "planner", name: "Release Track", tone: "indigo", glyph: "spark" },
  { id: "ci", name: "CI Runner", tone: "rose", glyph: "bars" },
  { id: "fixer", name: "Rollback Track", tone: "emerald", glyph: "grid" },
];

const RECOVERY_TASKS: SwimlaneTask[] = [
  { id: "cut", laneId: "planner", label: "Cut release tag", start: 0.5, end: 5.2, source: "linear" },
  {
    id: "tests",
    laneId: "ci",
    label: "Migration check failed",
    start: 6.2,
    end: 13.0,
    status: "error",
    source: "github",
  },
  { id: "patch", laneId: "fixer", label: "Generate rollback SQL", start: 13.8, end: 22.0, source: "postgresql" },
];

const RECOVERY_HANDOFFS: SwimlaneHandoff[] = [
  { fromTaskId: "cut", toTaskId: "tests" },
  { fromTaskId: "tests", toTaskId: "patch", status: "error" },
];

/* ============================================================================
   4. Completed Fit-to-Width Pipeline
   ============================================================================ */

const SNAPSHOT_LANES: SwimlaneAgent[] = [
  { id: "ingest", name: "Ingest", tone: "cyan", glyph: "diamond" },
  { id: "synth", name: "Synthesis", tone: "purple", glyph: "bridge" },
];

const SNAPSHOT_TASKS: SwimlaneTask[] = [
  { id: "s1", laneId: "ingest", label: "SEC 10-K", start: 0.2, end: 7.4, source: "sec" },
  { id: "s2", laneId: "synth", label: "Footnotes", start: 8.0, end: 15.2, source: "notion" },
  { id: "s3", laneId: "ingest", label: "Comps", start: 15.8, end: 22.0, source: "bloomberg" },
];

const SNAPSHOT_HANDOFFS: SwimlaneHandoff[] = [
  { fromTaskId: "s1", toTaskId: "s2" },
  { fromTaskId: "s2", toTaskId: "s3" },
];

const NOOP = () => {};

/* ============================================================================
   Capture Modes
   ============================================================================ */

function CaptureReference({ initialTheme }: { initialTheme: "light" | "dark" }) {
  const params = new URLSearchParams(window.location.search);
  const t = Number(params.get("t") ?? (initialTheme === "dark" ? "15.4" : "13.0"));
  const pct = params.has("pct") ? Number(params.get("pct")) : Math.round((t / PRICING_DURATION) * 100);
  const expanded = params.get("expanded") !== "false";
  const rawHover = params.get("hover");
  const safeHover = rawHover && PRICING_LANES.some((l) => l.id === rawHover) ? rawHover : undefined;

  useEffect(() => {
    document.documentElement.classList.toggle("dark", initialTheme === "dark");
  }, [initialTheme]);

  return (
    <div
      className={
        initialTheme === "dark"
          ? "min-h-screen w-full bg-[#17171a] flex items-center justify-center p-12"
          : "min-h-screen w-full bg-[#f5f5f7] flex items-center justify-center p-12"
      }
    >
      <div className="w-[436px]">
        <AgentSwimlaneCard
          title="Pricing Page"
          lanes={PRICING_LANES}
          tasks={PRICING_TASKS}
          handoffs={PRICING_HANDOFFS}
          currentTime={t}
          totalDuration={PRICING_DURATION}
          progress={pct}
          priority="urgent"
          defaultExpanded={expanded}
          hoveredLaneId={safeHover}
          onMenuClick={NOOP}
          theme={initialTheme}
          tickInterval={5}
        />
      </div>
    </div>
  );
}

function CaptureCompactAndThemes() {
  useEffect(() => {
    document.documentElement.classList.remove("dark");
  }, []);

  return (
    <div className="min-h-screen w-full bg-[#f4f3ef] p-10 flex items-center justify-center">
      <div className="w-[960px] grid grid-cols-2 gap-7">
        <div className="rounded-3xl bg-[#f7f7f9] border border-black/[0.06] p-7 flex flex-col gap-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Light · Expanded Swimlane &amp; Collapsed Pill
          </div>
          <AgentSwimlaneCard
            title="Pricing Page"
            lanes={PRICING_LANES}
            tasks={PRICING_TASKS}
            handoffs={PRICING_HANDOFFS}
            currentTime={13.0}
            totalDuration={PRICING_DURATION}
            progress={37}
            priority="urgent"
            onMenuClick={NOOP}
            tickInterval={5}
            theme="light"
          />
          <AgentSwimlaneCard
            title="Pricing Page"
            lanes={PRICING_LANES}
            tasks={PRICING_TASKS}
            handoffs={PRICING_HANDOFFS}
            currentTime={20.2}
            totalDuration={PRICING_DURATION}
            progress={77}
            runtimeSeconds={21}
            priority="urgent"
            defaultExpanded={false}
            onMenuClick={NOOP}
            theme="light"
          />
        </div>

        <div className="dark rounded-3xl bg-[#18181b] border border-white/[0.07] p-7 flex flex-col gap-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Dark · Expanded Swimlane &amp; Collapsed Pill
          </div>
          <AgentSwimlaneCard
            title="Pricing Page"
            lanes={PRICING_LANES}
            tasks={PRICING_TASKS}
            handoffs={PRICING_HANDOFFS}
            currentTime={15.6}
            totalDuration={PRICING_DURATION}
            progress={55}
            priority="urgent"
            onMenuClick={NOOP}
            tickInterval={5}
            theme="dark"
          />
          <AgentSwimlaneCard
            title="Pricing Page"
            lanes={PRICING_LANES}
            tasks={PRICING_TASKS}
            handoffs={PRICING_HANDOFFS}
            currentTime={22.4}
            totalDuration={PRICING_DURATION}
            progress={78}
            runtimeSeconds={21}
            priority="urgent"
            defaultExpanded={false}
            onMenuClick={NOOP}
            theme="dark"
          />
        </div>
      </div>
    </div>
  );
}

function CaptureAllFormsShowcase() {
  useEffect(() => {
    document.documentElement.classList.remove("dark");
  }, []);

  return (
    <div className="min-h-screen w-full bg-[#f4f3ef] p-10 flex items-center justify-center">
      <div className="w-[1020px] grid grid-cols-2 gap-6 items-start">
        <div className="rounded-3xl border border-black/[0.06] bg-[#f7f7f9] p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              5-Lane Fan-Out / Fan-In · Parallel Workstreams
            </span>
            <span className="rounded-full bg-zinc-200/80 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
              5 lanes · 7 handoffs
            </span>
          </div>
          <AgentSwimlaneCard
            title="Project Atlas IC Memo"
            subtitle="5 workstreams · parallel diligence"
            icon={<Layers size={16} />}
            iconTone="indigo"
            lanes={DILIGENCE_LANES}
            tasks={DILIGENCE_TASKS}
            handoffs={DILIGENCE_HANDOFFS}
            currentTime={15.2}
            totalDuration={31}
            priority="high"
            onMenuClick={NOOP}
            tickInterval={5}
            theme="light"
          />
        </div>

        <div className="dark rounded-3xl border border-white/[0.07] bg-[#16161a] p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Error Recovery &amp; Custom Metrics
            </span>
            <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-zinc-300">
              custom footer
            </span>
          </div>
          <AgentSwimlaneCard
            title="Prod Schema Migration"
            icon={<AlertTriangle size={16} />}
            iconTone="rose"
            lanes={RECOVERY_LANES}
            tasks={RECOVERY_TASKS}
            handoffs={RECOVERY_HANDOFFS}
            currentTime={17.6}
            totalDuration={23}
            status="running"
            progressVariant="tone"
            onMenuClick={NOOP}
            tickInterval={5}
            theme="dark"
            metrics={[
              {
                id: "cost",
                label: "Cost",
                icon: <Coins size={15} className="text-amber-400" />,
                value: "$0.38",
              },
              {
                id: "tokens",
                label: "Tokens",
                icon: <Cpu size={15} className="text-zinc-400" />,
                value: "34.2k",
              },
              {
                id: "runtime",
                label: "Runtime",
                isRuntime: true,
                icon: <Terminal size={15} className="text-blue-400" />,
                value: "17 s",
              },
              {
                id: "guard",
                label: "Policy",
                icon: <ShieldCheck size={15} className="text-emerald-400" />,
                value: "Safe",
              },
            ]}
          />

          <AgentSwimlaneCard
            title="Project Atlas IC Memo"
            icon={<Layers size={16} />}
            iconTone="indigo"
            lanes={DILIGENCE_LANES}
            tasks={DILIGENCE_TASKS}
            handoffs={DILIGENCE_HANDOFFS}
            currentTime={15.2}
            totalDuration={31}
            defaultExpanded={false}
            maxCompactAvatars={3}
            onMenuClick={NOOP}
            theme="dark"
          />
        </div>

        <div className="rounded-3xl border border-black/[0.06] bg-[#f7f7f9] p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Completed · Fit-to-Width Snapshot
            </span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              fitToWidth · 100%
            </span>
          </div>
          <AgentSwimlaneCard
            title="10-K Comps Extraction"
            icon={<CheckCircle2 size={16} />}
            iconTone="emerald"
            status="done"
            lanes={SNAPSHOT_LANES}
            tasks={SNAPSHOT_TASKS}
            handoffs={SNAPSHOT_HANDOFFS}
            currentTime={22.0}
            totalDuration={22}
            fitToWidth
            showPlayhead={false}
            priority="medium"
            variant="flat"
            onMenuClick={NOOP}
            theme="light"
          />
        </div>

        <div className="dark rounded-3xl border border-white/[0.07] bg-[#16161a] p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Footerless Subtle Variant
            </span>
            <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-zinc-300">
              showFooter=false
            </span>
          </div>
          <AgentSwimlaneCard
            title="Pricing Page"
            icon={<Sparkles size={16} />}
            iconTone="purple"
            lanes={PRICING_LANES}
            tasks={PRICING_TASKS}
            handoffs={PRICING_HANDOFFS}
            currentTime={19.6}
            totalDuration={PRICING_DURATION}
            showFooter={false}
            variant="subtle"
            onMenuClick={NOOP}
            tickInterval={5}
            theme="dark"
          />
        </div>
      </div>
    </div>
  );
}

function CaptureChoreographedDemo() {
  const [simMs, setSimMs] = useState(0);
  const [dark, setDark] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [currentTime, setCurrentTime] = useState(11.8);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const TOTAL_MS = 10400;

    const tick = (now: number) => {
      const elapsed = (now - start) % TOTAL_MS;
      setSimMs(elapsed);
      setDark(elapsed >= 1800 && elapsed < 4400);
      setExpanded(elapsed < 5800 || elapsed >= 8500);

      if (elapsed < 7200) {
        setCurrentTime(11.8 + (elapsed / 7200) * 11.0);
      } else if (elapsed < 8500) {
        setCurrentTime(10.5 + ((elapsed - 7200) / 1300) * 1.7);
      } else {
        setCurrentTime(12.2 + ((elapsed - 8500) / 1900) * 3.0);
      }

      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const hoveredLaneId =
    simMs >= 2100 && simMs < 2850
      ? "orchestrator"
      : simMs >= 2850 && simMs < 3600
        ? "builder"
        : simMs >= 3600 && simMs < 4300
          ? "reviewer"
          : simMs >= 4800 && simMs < 5300
            ? "orchestrator"
            : simMs >= 5300 && simMs < 5750
              ? "reviewer"
              : null;

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-10 transition-colors duration-300"
      style={{ backgroundColor: dark ? "#16161a" : "#f5f5f7" }}
    >
      <div className="w-[440px] min-h-[340px] flex items-center justify-center">
        <AgentSwimlaneCard
          title="Pricing Page"
          lanes={PRICING_LANES}
          tasks={PRICING_TASKS}
          handoffs={PRICING_HANDOFFS}
          currentTime={currentTime}
          totalDuration={PRICING_DURATION}
          priority="urgent"
          expanded={expanded}
          onExpandedChange={setExpanded}
          hoveredLaneId={hoveredLaneId}
          onMenuClick={NOOP}
          tickInterval={5}
          theme={dark ? "dark" : "light"}
        />
      </div>
    </div>
  );
}

function CaptureMorphDemo() {
  const params = new URLSearchParams(window.location.search);
  const dark = params.get("theme") === "dark";
  const [expanded, setExpanded] = useState(true);
  const [currentTime, setCurrentTime] = useState(12.2);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const PERIOD = 6400;

    const tick = (now: number) => {
      const elapsed = (now - start) % PERIOD;
      setExpanded(elapsed < 2600 || elapsed >= 4800);
      setCurrentTime(12.2 + (elapsed / PERIOD) * 11.4);
      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-10"
      style={{ backgroundColor: dark ? "#16161a" : "#f5f5f7" }}
    >
      <div className="w-[440px] min-h-[340px] flex items-center justify-center">
        <AgentSwimlaneCard
          title="Pricing Page"
          lanes={PRICING_LANES}
          tasks={PRICING_TASKS}
          handoffs={PRICING_HANDOFFS}
          currentTime={currentTime}
          totalDuration={PRICING_DURATION}
          priority="urgent"
          expanded={expanded}
          onExpandedChange={setExpanded}
          onMenuClick={NOOP}
          tickInterval={5}
          theme={dark ? "dark" : "light"}
        />
      </div>
    </div>
  );
}

function InteractivePlayground() {
  const [dark, setDark] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [expanded, setExpanded] = useState(true);
  const [currentTime, setCurrentTime] = useState(12.5);
  const [speed, setSpeed] = useState(1);
  const [lastEvent, setLastEvent] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000) * speed;
      last = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        return next >= PRICING_DURATION ? 0 : next;
      });
      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [playing, speed]);

  return (
    <div className="min-h-screen w-full bg-background text-foreground px-6 py-10">
      <div className="mx-auto max-w-5xl flex flex-col gap-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
          <div>
            <h1 className="m-0 text-lg font-semibold tracking-tight">
              AgentSwimlaneCard — Isolated Component Preview
            </h1>
            <p className="m-0 mt-1 text-[13px] text-muted-foreground">
              Standalone multi-lane workflow swimlane card with native scroll, DAG handoffs, live scrubbing, shared-element morphing, and custom metrics.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn small" onClick={() => setPlaying((p) => !p)}>
              {playing ? <Pause size={13} /> : <Play size={13} />}
              {playing ? "Pause" : "Play"}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setCurrentTime(0);
                setPlaying(true);
              }}
            >
              <RotateCcw size={13} />
              Restart
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => setSpeed((s) => (s === 1 ? 2 : s === 2 ? 0.5 : 1))}
            >
              {speed}x
            </button>
            <button type="button" className="btn small" onClick={() => setExpanded((e) => !e)}>
              {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              {expanded ? "Collapse" : "Expand"}
            </button>
            <button type="button" className="btn small" onClick={() => setDark((d) => !d)}>
              {dark ? <Sun size={13} /> : <Moon size={13} />}
              {dark ? "Light" : "Dark"}
            </button>
          </div>
        </header>

        <div className="flex items-center gap-4 rounded-xl border border-border bg-card/70 px-4 py-3">
          <span className="text-[12px] font-medium text-muted-foreground shrink-0">
            Playhead: <span className="tabular-nums text-foreground">{currentTime.toFixed(1)}s</span> / {PRICING_DURATION}s
          </span>
          <input
            type="range"
            min={0}
            max={PRICING_DURATION}
            step={0.1}
            value={currentTime}
            onChange={(e) => {
              setPlaying(false);
              setCurrentTime(Number(e.target.value));
            }}
            className="flex-1 accent-blue-600"
          />
          {lastEvent && (
            <span className="text-[12px] text-muted-foreground truncate max-w-[240px]">
              Event: <strong className="font-medium text-foreground">{lastEvent}</strong>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 items-start">
          <div className="flex flex-col gap-3">
            <div className="text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              Reference Layout · Click header to morph, drag timeline, scrub axis
            </div>
            <div className="max-w-[440px]">
              <AgentSwimlaneCard
                title="Pricing Page"
                lanes={PRICING_LANES}
                tasks={PRICING_TASKS}
                handoffs={PRICING_HANDOFFS}
                currentTime={currentTime}
                totalDuration={PRICING_DURATION}
                priority="urgent"
                expanded={expanded}
                onExpandedChange={setExpanded}
                scrubbable
                onSeek={(t) => {
                  setPlaying(false);
                  setCurrentTime(t);
                }}
                onTaskClick={(task) => setLastEvent(`Clicked task "${task.label}"`)}
                onLaneClick={(lane) => setLastEvent(`Clicked lane "${lane.name}"`)}
                menuItems={[
                  {
                    id: "toggle",
                    label: expanded ? "Compact view" : "Expand swimlanes",
                    onSelect: () => setExpanded((e) => !e),
                  },
                  {
                    id: "play",
                    label: playing ? "Pause playback" : "Resume playback",
                    onSelect: () => setPlaying((p) => !p),
                  },
                  {
                    id: "reset",
                    label: "Restart timeline",
                    onSelect: () => setCurrentTime(0),
                  },
                ]}
                tickInterval={5}
              />
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div className="text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              5-Lane Fan-Out / Fan-In Workflow
            </div>
            <div className="max-w-[460px]">
              <AgentSwimlaneCard
                title="Project Atlas IC Memo"
                icon={<Layers size={16} />}
                iconTone="indigo"
                lanes={DILIGENCE_LANES}
                tasks={DILIGENCE_TASKS}
                handoffs={DILIGENCE_HANDOFFS}
                currentTime={(currentTime / PRICING_DURATION) * 30.5}
                totalDuration={31}
                priority="high"
                maxCompactAvatars={3}
                tickInterval={5}
                onTaskClick={(task) => setLastEvent(`Clicked "${task.label}"`)}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function mountAgentSwimlanePreview(): void {
  const rootEl = document.getElementById("root");
  if (!rootEl) return;
  const mode = new URLSearchParams(window.location.search).get("mode");
  createRoot(rootEl).render(
    <StrictMode>
      {mode === "reference-light" ? (
        <CaptureReference initialTheme="light" />
      ) : mode === "reference-dark" ? (
        <CaptureReference initialTheme="dark" />
      ) : mode === "compact-compare" ? (
        <CaptureCompactAndThemes />
      ) : mode === "showcase" ? (
        <CaptureAllFormsShowcase />
      ) : mode === "live-demo" ? (
        <CaptureChoreographedDemo />
      ) : mode === "morph-demo" ? (
        <CaptureMorphDemo />
      ) : (
        <InteractivePlayground />
      )}
    </StrictMode>,
  );
}

mountAgentSwimlanePreview();

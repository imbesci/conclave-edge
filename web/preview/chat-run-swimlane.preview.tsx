import { Link2, MessageSquare, MoreHorizontal, PanelRight, X } from "lucide-react";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./preview.css";
import { ChatRunSwimlane } from "@/components/space/run-swimlane/ChatRunSwimlane";
import { Button } from "@/components/ui/Button";
import {
  api,
  type Approval,
  type Artifact,
  type RunState,
  type SpaceTaskSummary,
  type StreamActivity,
  type StreamDraft,
  type StreamSubagent,
  type TaskStep,
} from "@/lib/api";

const params = new URLSearchParams(window.location.search);
const scenario = params.get("scenario") ?? "single";
const isDone = params.get("done") === "1";
const inThread = params.get("thread") === "1";
const ROOT = "t_root";

type Row = [start: number, end: number | null, tool: string, agent?: string, more?: Partial<StreamActivity>];

const SINGLE: Row[] = [
  ...Array.from({ length: 6 }, (_, i): Row => [
    17.58 + i * 0.001,
    17.66,
    "room_files.read",
    "own",
    { args_preview: `artifact=art_pdf${i}` },
  ]),
  [25.77, 25.8, "room_files.read", "own", { args_preview: "artifact=art_pdf6" }],
  [25.79, 26.33, "sandbox.office_inspect", "own", { args_preview: "artifact=art_xlsx1" }],
  [25.79, 26.14, "sandbox.office_inspect", "own", { args_preview: "artifact=art_xlsx2" }],
  [25.79, 25.89, "store1.query", "own", { status: "failed", error: "No such column" }],
  [25.8, 25.93, "store1.query"],
  [25.8, 25.88, "crm.search"],
  [25.79, 25.83, "room_files.read", "own", { args_preview: "artifact=art_pdf7" }],
  [25.79, 25.83, "room_files.read", "own", { args_preview: "artifact=art_pdf8" }],
  [37.77, 37.94, "store1.query"],
  ...Array.from({ length: 5 }, (_, i): Row => [37.79 + i * 0.001, 37.93, "store1.search"]),
  [44.87, 44.95, "store1.query"],
  ...Array.from({ length: 4 }, (_, i): Row => [
    44.89 + i * 0.001,
    45.31,
    "sandbox.load_data",
    "own",
    { args_preview: `path=data/desk_${i}.csv` },
  ]),
  ...Array.from({ length: 4 }, (_, i): Row => [50.58 + i * 0.002, 50.74, "store1.query"]),
  [55.37, 55.47, "store1.query"],
  [55.38, 55.48, "store1.query"],
  [58.43, 58.55, "docs.search", "own", { args_preview: "query=portfolio outlook" }],
  [199.08, 201.08, "sandbox.python", "own", { args_preview: "code: import json, os" }],
];

const SUBTASKS: [id: string, title: string][] = [
  ["A", "Build portfolio workbook"],
  ["B", "Build executive summary deck"],
  ["C", "Write outlook PDF report"],
];
const FANOUT: Row[] = [
  ...SINGLE,
  ...SUBTASKS.map(([id, title], i): Row => [
    283.08 + i * 0.02,
    1150 + i * 22,
    "delegate.subagent",
    "own",
    { child_task_id: id, title, label: title, args_preview: `${title} from the whole book` },
  ]),
  [292.5, 293.13, "sandbox.seed_from_parent", "A"],
  [299.26, 299.67, "sandbox.seed_from_parent", "C"],
  [301.82, 302.03, "sandbox.seed_from_parent", "B"],
  [309.37, 309.61, "sandbox.python", "A"],
  [312.98, 313.23, "sandbox.python", "C"],
  [319.02, 319.47, "sandbox.python", "B"],
  [328.65, 328.93, "sandbox.python", "A"],
  [334.6, 334.93, "sandbox.python", "C"],
  [334.64, 334.8, "room_files.read", "C"],
  [337.89, 338.18, "sandbox.python", "B"],
  [398.47, 398.81, "sandbox.python", "A"],
  [403.02, 403.55, "sandbox.office_inspect", "C"],
  [417.66, 418.19, "sandbox.python", "B"],
  [478.09, 478.14, "room_files.read", "A"],
  [487.62, 487.91, "sandbox.office_inspect", "C"],
  [500.22, 500.3, "room_files.search", "B"],
  [649.61, 650.72, "sandbox.python", "A", { args_preview: "path=out/portfolio_workbook.xlsx" }],
  [744.3, 745.47, "sandbox.python", "C"],
  [786.62, 787.26, "sandbox.office_create", "B", { args_preview: "path=out/executive_summary.pptx" }],
  [1136.98, 1137.6, "sandbox.python", "C"],
  [1140.56, 1140.95, "sandbox.office_inspect", "B", { args_preview: "path=out/executive_summary.pptx" }],
];

const QUICK: Row[] = [[3.2, 4.1, "store1.query"]];

const APPROVAL: Row[] = [
  [6.1, 7.4, "docs.search"],
  [14.8, 16.2, "sandbox.python"],
  [31.5, null, "actions.send", "own", { status: "waiting", label: "Send the summary" }],
];

const RUNS: Record<string, { rows: Row[]; at: number; prompt: string }> = {
  single: {
    rows: SINGLE.slice(0, 32),
    at: 66,
    prompt: "Here is my whole book, create a powerpoint slide, an excel workbook and a PDF report",
  },
  fanout: {
    rows: FANOUT,
    at: 312,
    prompt: "Here is my whole book, create a powerpoint slide, an excel workbook and a PDF report",
  },
  quick: { rows: QUICK, at: 8, prompt: "What is our net exposure to Northwind?" },
  approval: { rows: APPROVAL, at: 47, prompt: "Summarize the covenant changes and send them to the desk" },
};

const run = RUNS[scenario] ?? RUNS.single!;
const at = Number(params.get("at") ?? run.at);
const startedMs = Date.now() - at * 1000;
const iso = (sec: number) => new Date(startedMs + sec * 1000).toISOString();
const taskOf = (agent = "own") => (agent === "own" ? ROOT : `t_${agent}`);

const heard = run.rows.filter(([start]) => start <= at);
const activities: StreamActivity[] = heard.map(([start, end, tool, agent = "own", more], i) => {
  const over = end !== null && (end <= at || isDone);
  return {
    step_id: `s${i}`,
    tool,
    label: tool,
    role: agent === "own" ? "lead" : "subagent",
    agent_task_id: taskOf(agent),
    parent_task_id: agent === "own" ? null : ROOT,
    started_at: iso(start),
    queued_at: iso(start),
    ...more,
    ...(more?.child_task_id ? { child_task_id: taskOf(more.child_task_id) } : {}),
    status: over ? (more?.status === "failed" ? "failed" : "done") : (more?.status ?? "running"),
    ...(over ? { ended_at: iso(Math.min(end!, at)) } : {}),
  };
});
const saved: TaskStep[] = activities.map((a) => ({
  stepId: a.step_id,
  rootTaskId: ROOT,
  taskId: a.agent_task_id!,
  role: a.role,
  tool: a.tool,
  label: a.label,
  replaySafe: true,
  status: a.status as TaskStep["status"],
  argsPreview: a.args_preview,
  error: a.error,
  childTaskId: a.child_task_id ?? undefined,
  title: a.title,
  createdAt: a.started_at,
  startedAt: a.started_at,
  endedAt: a.ended_at,
}));
const subagents: StreamSubagent[] = activities
  .filter((a) => a.child_task_id)
  .map((a) => ({
    task_id: a.child_task_id!,
    parent_task_id: ROOT,
    role: "subagent",
    status: a.status,
    title: a.title,
    step_count: activities.filter((s) => s.agent_task_id === a.child_task_id).length,
    spawned_from_step_id: a.step_id,
    queued_at: a.started_at,
    started_at: a.started_at,
    ended_at: a.ended_at,
  }));
const latest = (list: StreamActivity[]) => {
  const kept = new Map<string, StreamActivity[]>();
  for (const a of list) kept.set(a.agent_task_id!, [...(kept.get(a.agent_task_id!) ?? []), a].slice(-40));
  return list.filter((a) => kept.get(a.agent_task_id!)!.includes(a));
};

const status = isDone ? "done" : "running";
const tasks: SpaceTaskSummary[] = [
  {
    task_id: ROOT,
    status,
    requested_by: "me",
    prompt: run.prompt,
    created_at: iso(0),
    ended_at: isDone ? iso(at) : null,
  },
  ...(params.get("two") === "1"
    ? [
        {
          task_id: "t_other",
          status: "running",
          requested_by: "ben",
          prompt: "Draft the IC memo for Kestrel",
          created_at: iso(at - 14),
        },
      ]
    : []),
];
const streams: StreamDraft[] = isDone
  ? []
  : [
      {
        task_id: ROOT,
        role: "lead",
        text: "",
        thinking: "",
        steers: [],
        seq: 1,
        started_at: iso(0),
        phase: subagents.some((s) => s.status === "running") ? "activity" : "thinking",
        activities: latest(activities),
        subagents,
        updatedAt: Date.now(),
      },
      ...(params.get("two") === "1"
        ? [
            {
              task_id: "t_other",
              role: "lead",
              text: "",
              thinking: "",
              steers: [],
              seq: 1,
              phase: "thinking",
              started_at: iso(at - 14),
              activities: [],
              updatedAt: Date.now(),
            },
          ]
        : []),
    ];
const approvals: Approval[] =
  scenario === "approval" && !isDone
    ? [
        {
          approval_id: "a1",
          task_id: ROOT,
          approver: "me",
          tool: "actions.send",
          status: "pending",
          summary: {},
        },
      ]
    : [];
const files: Artifact[] = [
  ...Array.from({ length: 9 }, (_, i): Artifact => ({
    artifact_id: `art_pdf${i}`,
    name: `filing_${i}.pdf`,
    kind: "pdf",
    size_bytes: 1,
    created_at: iso(0),
    task_id: null,
  })),
  {
    artifact_id: "art_xlsx1",
    name: "portfolio.xlsx",
    kind: "xlsx",
    size_bytes: 1,
    created_at: iso(0),
    task_id: null,
  },
  {
    artifact_id: "art_xlsx2",
    name: "covenants.xlsx",
    kind: "xlsx",
    size_bytes: 1,
    created_at: iso(0),
    task_id: null,
  },
];

Object.assign(api, {
  run: async (id: string): Promise<RunState> => ({
    task_id: id,
    status: id === ROOT ? status : "running",
    requested_by: "me",
    role: "lead",
    created_at: id === ROOT ? iso(0) : iso(at - 14),
    ended_at: id === ROOT && isDone ? iso(at) : null,
    usage: { latency_ms: at * 1000 },
    workflow: { phase: status, activations: 1, pendingApprovals: 0, steps: id === ROOT ? saved : [] },
  }),
});

function Trigger() {
  return (
    <ChatRunSwimlane
      me="me"
      inThread={inThread}
      tasks={inThread ? undefined : tasks}
      taskStatuses={{ [ROOT]: status }}
      messages={[
        {
          message_id: "m1",
          epoch: 1,
          author: "me",
          kind: "task",
          body: { prompt: run.prompt },
          task_id: ROOT,
          created_at: iso(0),
        },
      ]}
      streams={streams}
      approvals={approvals}
      files={files}
      onOpenTask={() => {}}
      onLineage={() => {}}
      onCancelTask={() => {}}
    />
  );
}

function Feed() {
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        padding: "18px 28px",
        display: "flex",
        flexDirection: "column",
        gap: 14,
        color: "var(--muted-text)",
        fontSize: 14,
      }}
    >
      {[
        "Here is my whole book, create a powerpoint slide, an excel workbook and a PDF report.",
        "Reading the uploaded files and the warehouse…",
        "",
        "",
      ].map((line, i) => (
        <div
          key={i}
          style={{
            maxWidth: 620,
            minHeight: 44,
            padding: "12px 14px",
            borderRadius: 12,
            background: "var(--surface-subtle)",
          }}
        >
          {line}
        </div>
      ))}
    </div>
  );
}

function ThreadLayout() {
  return (
    <div style={{ height: "100vh", display: "flex", justifyContent: "flex-end", background: "var(--bg)" }}>
      <aside
        className="aside thread-drawer"
        style={{
          width: "min(440px, 100vw)",
          flex: "none",
          maxWidth: "100vw",
          padding: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div className="drawer-head">
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <MessageSquare size={14} className="text-blue-500 shrink-0" />
            <strong>Thread</strong>
            <span className="lbl">3 replies</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
            <Trigger />
            <Button size="icon" variant="ghost" aria-label="Copy thread link">
              <Link2 size={13} />
            </Button>
            <Button size="icon" variant="ghost" aria-label="Close thread">
              <X size={14} />
            </Button>
          </div>
        </div>
        <Feed />
      </aside>
    </div>
  );
}

function RoomLayout() {
  return (
    <div className="main" style={{ height: "100vh" }}>
      <header className="space-head head">
        <div className="space-head-lead">
          <h1 className="space-title">Whole book review</h1>
        </div>
        <div className="space-head-acts">
          <Trigger />
          <button type="button" className="head-icon-btn" aria-label="Room options">
            <MoreHorizontal size={16} />
          </button>
          <Button
            size="icon"
            className="aside-toggle-btn"
            variant="secondary"
            aria-label="Toggle room details"
          >
            <PanelRight size={15} />
          </Button>
        </div>
      </header>
      <Feed />
      <div className="composer-wrap">
        <div
          style={{
            height: 96,
            borderRadius: 18,
            border: "1px solid var(--line)",
            background: "var(--card)",
            padding: 16,
            color: "var(--muted-text)",
            fontSize: 14,
          }}
        >
          Steer the live agent…
        </div>
      </div>
    </div>
  );
}

function Page() {
  useEffect(() => {
    document.documentElement.classList.toggle("dark", params.get("theme") === "dark");
    if (params.get("open") === "0") return;
    const timer = window.setTimeout(
      () => document.querySelector<HTMLElement>('[data-testid="conclave-swimlane-trigger"]')?.click(),
      250,
    );
    return () => window.clearTimeout(timer);
  }, []);
  return inThread ? <ThreadLayout /> : <RoomLayout />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);

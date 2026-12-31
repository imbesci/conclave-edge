import {
  ArrowDown,
  Bell,
  BellOff,
  Check,
  Code2,
  FileSearch,
  GitBranch,
  Hash,
  Loader2,
  Download,
  Lock,
  Mail,
  Menu as MenuIcon,
  PanelRight,
  Pencil,
  ShieldCheck,
  Sparkles,
  Upload,
  User,
  UserPlus,
  Wand2,
  X,
} from "lucide-react";
import {
  type JSX,
  type Dispatch,
  type ForwardedRef,
  forwardRef,
  lazy,
  type RefObject,
  type SetStateAction,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { LogOut } from "lucide-react";
import { Menu, MenuItem } from "../ui/Menu";
import { toast } from "sonner";

import { closingApi } from "@/lib/access";
import { useFeature } from "@/lib/feature-flags";
import { SpaceContext } from "@/lib/space-context";
import { confirmDialog } from "@/lib/confirm";
import { modeLabel } from "@/lib/agent-modes";
import {
  api,
  ApiError,
  clearArtifactBytesCache,
  getCachedSpace,
  getCacheEpoch,
  getServerClockOffsetMs,
  invalidateArtifactDetail,
  invalidateSpaceCache,
  observeServerTime,
  live,
  loadThreadModelPref,
  saveThreadModelPref,
  setCachedSpace,
  type Approval,
  type Artifact,
  type ChannelBinding,
  type LiveHandle,
  type LiveUpdate,
  type Message,
  type ModelsCatalog,
  type PresenceViewer,
  type RoomMemory,
  type Skill,
  type Space,
  type SpaceDetail,
  type SpaceTaskSummary,
  type StreamDraft,
  type StreamActivity,
  type StreamEvent,
  type StreamSubagent,
  type ThreadModelPref,
  type Person,
  type SpaceCacheEntry,
} from "@/lib/api";
import { formatBadgeCount, type RoomUnread } from "@/lib/notifications";
import { useUserPreferences } from "@/lib/preferences";
import { removeSent, roomDraftKey } from "@/lib/drafts";
import {
  addRoomPendingSend,
  clearRecentRoomTask,
  enqueueRoomOp,
  failRoomPendingSend,
  getRecentRoomTask,
  hasMatchingCanonicalMessage,
  mountRoomOwner,
  nextClientId,
  pruneRoomPendingSends,
  recordRecentRoomTask,
  removeRoomPendingSend,
  sentFilesCache,
  updateRoomPendingSend,
  useRoomPendingSends,
  type PendingRoomSend,
} from "@/lib/pending-sends";
import { reviewApi, type AudienceMode, type ReviewAnchor } from "@/lib/review";
import { scenariosApi } from "@/lib/scenarios";
import { searchApi } from "@/lib/search";
import { cn, nameOf, typingInField } from "@/lib/utils";
import "../search/search.css";
import { Badge, Button } from "../ui/primitives";
import type { ArtifactDrawerHandle } from "../viewers/ArtifactDrawer";
import { CitationDrawer } from "../viewers/CitationDrawer";
import { DiffDrawer, type DiffRequest } from "../viewers/DiffDrawer";
import { closeEvidencePanel } from "../viewers/EvidenceViewer";

const ArtifactDrawer = lazy(() =>
  import("../viewers/ArtifactDrawer").then((m) => ({ default: m.ArtifactDrawer })),
);
const LineageModal = lazy(() => import("../viewers/LineageModal").then((m) => ({ default: m.LineageModal })));

function stableStringify(val: unknown): string {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(",")}]`;
  const entries = Object.entries(val as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

function approvalsSignature(list: Approval[]): string {
  return stableStringify(list);
}

function filesSignature(list: Artifact[]): string {
  return stableStringify(list.map(({ inline_content: _ignored, ...rest }) => rest));
}

function memoriesSignature(list: RoomMemory[]): string {
  return stableStringify(list);
}
import { ChatRunSwimlane } from "./ChatRunSwimlane";
import { ChatTurnRail } from "./ChatTurnRail";
import { LiveStreamCard, MessageFeedList, OptimisticMessageRow, type MessageFeedHandle } from "./Feed";
import { SpaceAside, type AsideTab } from "./SpaceAside";
import {
  SpaceComposer,
  type AgentRole,
  type SpaceComposerHandle,
  type SteerFallbackPayload,
} from "./SpaceComposer";
import { ClosedBar } from "./ClosedBar";
import { SpaceInviteModal } from "./SpaceInviteModal";
import { SpaceShareDrawer } from "./SpaceShareDrawer";
import { SpaceThreadDrawer } from "./SpaceThreadDrawer";
import { locateCitation, type CitationTarget, type Located } from "@/lib/cite-locate";
import { indexCitations } from "@/lib/citations";
import {
  computeOutdatedSources,
  ProofActionsContext,
  ProofActiveContext,
  ProofInspectorContext,
  type ProofTarget,
} from "../verification/ProofContext";
import { ProofDrawer } from "../verification/ProofDrawer";
import { ifDiscardable } from "@/lib/unsaved-guard";

function markRemovedArtifactsInMessages(
  list: Message[],
  removedById: Map<string, Partial<Artifact>>,
): Message[] {
  if (removedById.size === 0) return list;
  let anyChanged = false;
  const next = list.map((m) => {
    const body = m.body;
    if (!body || typeof body !== "object") return m;
    let msgChanged = false;
    const nextBody: Record<string, unknown> = { ...body };
    if (Array.isArray(body.attachments)) {
      let attChanged = false;
      const nextAtts = body.attachments.map((att: Record<string, unknown>) => {
        if (
          att &&
          typeof att === "object" &&
          typeof att.artifact_id === "string" &&
          removedById.has(att.artifact_id) &&
          !att.removed
        ) {
          attChanged = true;
          return { ...att, removed: true };
        }
        return att;
      });
      if (attChanged) {
        nextBody.attachments = nextAtts;
        msgChanged = true;
      }
    }
    if (Array.isArray(body.artifacts)) {
      let artChanged = false;
      const nextArts = body.artifacts.map((art: unknown) => {
        const aid =
          typeof art === "string"
            ? art.trim()
            : art &&
                typeof art === "object" &&
                typeof (art as { artifact_id?: unknown }).artifact_id === "string"
              ? (art as { artifact_id: string }).artifact_id
              : "";
        const info = aid ? removedById.get(aid) : undefined;
        if (info && !(art && typeof art === "object" && (art as { removed?: boolean }).removed)) {
          artChanged = true;
          const stub = {
            artifact_id: aid,
            title: info.title || info.name || aid,
            name: info.name || info.title || aid,
            kind: info.kind || "scenario",
            render_mode: info.render_mode || info.kind || "scenario",
            version: info.version,
            removed: true,
          };
          return art && typeof art === "object" ? { ...(art as Record<string, unknown>), ...stub } : stub;
        }
        return art;
      });
      if (artChanged) {
        nextBody.artifacts = nextArts;
        msgChanged = true;
      }
    }
    if (Array.isArray(body.calculations)) {
      let calcChanged = false;
      const nextCalcs = body.calculations.map((c: Record<string, unknown>) => {
        if (
          c &&
          typeof c === "object" &&
          typeof c.scenario_id === "string" &&
          removedById.has(c.scenario_id) &&
          !c.scenario_removed
        ) {
          calcChanged = true;
          return { ...c, scenario_removed: true };
        }
        return c;
      });
      if (calcChanged) {
        nextBody.calculations = nextCalcs;
        msgChanged = true;
      }
    }
    if (!msgChanged) return m;
    anyChanged = true;
    return { ...m, body: nextBody };
  });
  return anyChanged ? next : list;
}

export type SpaceViewHandle = {
  reconnectLive: () => void;
  prefillPrompt: (prompt: string) => void;
};

type SpaceViewProps = {
  spaceId: string;
  initialArtifactId?: string;
  initialArtifactPage?: number;
  initialArtifactHighlight?: string;
  initialArtifactCommentId?: string;
  initialArtifactReviewId?: string;
  focusMessageId?: string;
  focusNoteId?: string;
  pendingPrompt?: { id: number; text: string; skill?: Skill; send?: boolean } | null;
  onConsumedPrompt?: () => void;
  me: string;
  allSpaces: Space[];
  modelsCatalog?: ModelsCatalog;
  roomUnread?: RoomUnread;
  hasUnreadOtherRooms?: boolean;
  notificationCount?: number;
  unreadCap?: number;
  onOpenMobileNav?: () => void;
  onOpenNotifications?: () => void;
  onMarkRoomRead?: (spaceId: string, messageId?: string) => void;
  onMarkRoomUnread?: (spaceId: string, messageId?: string) => void;
  onToggleRoomMute?: (spaceId: string, muted: boolean) => void;
  onMarkThreadRead?: (spaceId: string, threadRootId: string) => void;
  onRefreshSpaces: () => void;
  onApprovalsChanged?: () => void;
  onSelectSpace: (spaceId: string) => void;
  onArtifactRouteChange?: (
    artifactId: string | undefined,
    page?: number | null,
    highlight?: string | null,
    opts?: { confirmed?: boolean },
  ) => void;
  onClearFocusMessage?: () => void;
  onOpenTask: (taskId: string) => void;
  onLeftSpace: () => void;
  onAuthExpired: () => void;
  onSpaceMissing?: () => void;
};

const MAX_ACTIVITIES_PER_AGENT = 40;
const MAX_TOTAL_ACTIVITIES = 200;
const SUBAGENT_ENDED = ["done", "failed", "cancelled"];

function withStepId(ids: Record<string, string[]>, step: StreamActivity): Record<string, string[]> {
  const agent = step.agent_task_id;
  if (!agent || ids[agent]?.includes(step.step_id)) return ids;
  return { ...ids, [agent]: [...(ids[agent] ?? []), step.step_id] };
}

const LASTING = ["title", "spawned_from_step_id", "queued_at", "started_at", "first_step_id"];

function withKnown<T extends object>(next: T, known: T | undefined): T {
  const missing = Object.entries(known ?? {}).filter(
    ([k, v]) => v && LASTING.includes(k) && !next[k as keyof T],
  );
  return { ...next, ...Object.fromEntries(missing) };
}

function withSubagent(subagents: StreamSubagent[], said: StreamSubagent): StreamSubagent[] {
  const known = subagents.find((s) => s.task_id === said.task_id);
  if (!known) return [...subagents, said];
  let next = withKnown(said, known);
  const again =
    Boolean(known.spawned_from_step_id) && next.spawned_from_step_id !== known.spawned_from_step_id;
  if (SUBAGENT_ENDED.includes(known.status) && !again) {
    next = { ...next, status: known.status, ended_at: known.ended_at ?? said.ended_at };
    if (!SUBAGENT_ENDED.includes(said.status)) next = { ...next, detail: known.detail, error: known.error };
  }
  return subagents.map((s) => (s === known ? next : s));
}

function withSubagentStep(
  subagents: StreamSubagent[],
  rootId: string,
  step: StreamActivity,
  fromSubagent: boolean,
  stepCount: number,
): StreamSubagent[] {
  const id = fromSubagent ? step.agent_task_id : step.child_task_id;
  if (!id) return subagents;
  const known = subagents.find((s) => s.task_id === id);
  const old = known ?? { task_id: id, parent_task_id: rootId, role: "", status: "running", step_count: 0 };
  const ended = SUBAGENT_ENDED.includes(old.status);
  const next: StreamSubagent = fromSubagent
    ? {
        ...old,
        role: step.role || old.role,
        step_count: Math.max(old.step_count, stepCount),
        last_step_label: step.label,
        title: old.title || step.title,
        started_at: old.started_at ?? step.started_at,
        first_step_id: old.first_step_id ?? step.step_id,
        last_step_id: step.step_id,
      }
    : {
        ...old,
        title: old.title || step.title,
        spawned_from_step_id: step.step_id,
        queued_at: old.queued_at ?? step.queued_at,
        started_at: step.started_at ?? old.started_at,
        ended_at: (ended ? old.ended_at : undefined) ?? step.ended_at,
        role: step.tool.split(".")[1] || old.role,
        brief: step.args_preview || old.brief,
        detail: step.detail,
        error: step.error,
        status: ended ? old.status : step.status,
      };
  return known ? subagents.map((s) => (s === known ? next : s)) : [...subagents, next];
}

function clockOffsetAfter(ev: StreamEvent, known: number | undefined): number | undefined {
  const receivedAt = Date.now();
  if (ev.server_time) return observeServerTime(ev.server_time, receivedAt) ?? known;
  if ((ev.kind !== "activity" && ev.kind !== "subagent") || getServerClockOffsetMs() !== undefined)
    return known;
  const ahead = Date.parse(ev.ended_at ?? ev.started_at ?? ev.queued_at ?? "") - receivedAt;
  if (!(Math.abs(ahead) > 5000)) return known;
  return Math.max(ahead, known ?? -Infinity);
}

type ApplyRunEventOptions = {
  prev: Record<string, StreamDraft>;
  ev: StreamEvent;
  id: string;
  fromSubagent: boolean;
  cur: StreamDraft;
};

function applyRunEvent({
  prev,
  ev,
  id,
  fromSubagent,
  cur,
}: ApplyRunEventOptions): Record<string, StreamDraft> | undefined {
  const threadRootId = ev.thread_root_id ?? cur.thread_root_id ?? null;
  if (ev.kind === "snapshot") {
    const isSameStep = (a: StreamActivity, b: StreamActivity) =>
      a.step_id === b.step_id && (a.agent_task_id ?? id) === (b.agent_task_id ?? id);
    return {
      ...prev,
      [id]: {
        task_id: id,
        role: ev.role || cur.role,
        thread_root_id: threadRootId,
        text: ev.text ?? cur.text,
        thinking: !ev.thinking || cur.thinking.endsWith(ev.thinking) ? cur.thinking : ev.thinking,
        activities:
          ev.activities?.map((a) =>
            withKnown(
              a,
              cur.activities.find((k) => isSameStep(k, a)),
            ),
          ) ?? cur.activities,
        steers: ev.steers ?? cur.steers,
        subagents:
          ev.subagents?.map((s) =>
            withKnown(
              s,
              cur.subagents?.find((k) => k.task_id === s.task_id),
            ),
          ) ?? cur.subagents,
        subagentStepIds: (ev.activities ?? []).reduce(withStepId, cur.subagentStepIds ?? {}),
        phase: ev.phase,
        writing: ev.writing,
        seq: ev.seq ?? cur.seq,
        started_at: ev.started_at ?? cur.started_at,
        serverClockOffsetMs: cur.serverClockOffsetMs,
        updatedAt: Date.now(),
      },
    };
  }
  if (ev.kind === "token") {
    if (ev.seq && ev.seq <= cur.seq && !ev.reset) return prev;
    return {
      ...prev,
      [id]: {
        ...cur,
        role: ev.role || cur.role,
        thread_root_id: threadRootId,
        text: ev.reset ? (ev.delta ?? "") : cur.text + (ev.delta ?? ""),
        phase: ev.kind,
        writing: null,
        seq: ev.seq ?? cur.seq,
        updatedAt: Date.now(),
      },
    };
  }
  if (ev.kind === "writing") {
    return {
      ...prev,
      [id]: {
        ...cur,
        thread_root_id: threadRootId,
        phase: ev.kind,
        writing: {
          tool: ev.tool ?? "",
          lines: ev.lines ?? 0,
          ...(ev.chars !== undefined ? { chars: ev.chars } : {}),
          ...(ev.preview ? { preview: ev.preview } : {}),
        },
        updatedAt: Date.now(),
      },
    };
  }
  if (ev.kind === "thinking") {
    return {
      ...prev,
      [id]: {
        ...cur,
        thread_root_id: threadRootId,
        thinking:
          ev.reset && cur.thinking
            ? `${cur.thinking.trimEnd()}\n\n${ev.delta ?? ""}`
            : cur.thinking + (ev.delta ?? ""),
        phase: ev.kind,
        writing: null,
        updatedAt: Date.now(),
      },
    };
  }
  if (ev.kind === "activity" && ev.step_id) {
    const agent = ev.agent_task_id ?? id;
    const isAgents = (a: StreamActivity) => (a.agent_task_id ?? id) === agent;
    const idx = cur.activities.findIndex((a) => a.step_id === ev.step_id && isAgents(a));
    const old = cur.activities[idx];
    const item: StreamActivity = {
      ...old,
      step_id: ev.step_id,
      tool: ev.tool ?? "",
      label: ev.label ?? "",
      role: ev.role ?? cur.role,
      status: ev.status ?? "running",
      args_preview: ev.args_preview || old?.args_preview,
      detail: ev.detail,
      error: ev.error,
      ...(ev.agent_task_id ? { agent_task_id: ev.agent_task_id } : {}),
      ...(ev.parent_task_id ? { parent_task_id: ev.parent_task_id } : {}),
      ...(ev.child_task_id ? { child_task_id: ev.child_task_id } : {}),
      ...(old?.title || ev.title ? { title: old?.title || ev.title } : {}),
      ...(ev.queued_at ? { queued_at: ev.queued_at } : {}),
      ...(ev.started_at ? { started_at: ev.started_at } : {}),
      ended_at: ev.ended_at ?? (SUBAGENT_ENDED.includes(ev.status ?? "") ? old?.ended_at : undefined),
    };
    let nextActs =
      idx >= 0 ? cur.activities.map((a, i) => (i === idx ? item : a)) : [...cur.activities, item];
    if (idx < 0) {
      const counts = new Map<string, number>();
      for (const a of nextActs)
        counts.set(a.agent_task_id ?? id, (counts.get(a.agent_task_id ?? id) ?? 0) + 1);
      const busiest = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
      const crowded =
        counts.get(agent)! > MAX_ACTIVITIES_PER_AGENT
          ? agent
          : nextActs.length > MAX_TOTAL_ACTIVITIES
            ? busiest
            : null;
      if (crowded !== null) {
        const oldest = nextActs.findIndex((a) => (a.agent_task_id ?? id) === crowded);
        nextActs = nextActs.filter((_, i) => i !== oldest);
      }
    }
    const counted = cur.subagentStepIds ?? {};
    const subagentStepIds = fromSubagent ? withStepId(counted, item) : counted;
    const before = cur.subagents?.find((s) => s.task_id === agent)?.step_count ?? 0;
    const stepCount = ev.step_count ?? before + (subagentStepIds === counted ? 0 : 1);
    const all = cur.subagents ?? [];
    const subagents = ev.subagent
      ? withSubagent(all, ev.subagent)
      : (ev.subagents ?? withSubagentStep(all, id, item, fromSubagent, stepCount));
    const next = { ...cur, activities: nextActs, subagents, subagentStepIds, updatedAt: Date.now() };
    return { ...prev, [id]: fromSubagent ? next : { ...next, phase: ev.kind, writing: null } };
  }
  return undefined;
}

export function reduceStreamEvent(
  prev: Record<string, StreamDraft>,
  ev: StreamEvent,
): Record<string, StreamDraft> {
  const id = ev.task_id;
  if (!id) return prev;
  if (ev.kind === "clear") {
    if (!(id in prev)) return prev;
    const next = { ...prev };
    delete next[id];
    return next;
  }
  if (ev.kind === "subagent") {
    const draft = prev[id];
    const all = draft?.subagents ?? [];
    const known = all.find((s) => s.task_id === ev.child_task_id);
    if (!draft || (known ? SUBAGENT_ENDED.includes(known.status) : !ev.subagent)) return prev;
    const said = ev.subagent ?? {
      ...known!,
      status: ev.status ?? "done",
      detail: undefined,
      ended_at: ev.ended_at ?? known!.ended_at,
    };
    const next = {
      ...draft,
      started_at: draft.started_at ?? ev.run_started_at,
      serverClockOffsetMs: clockOffsetAfter(ev, draft.serverClockOffsetMs),
      subagents: withSubagent(all, said),
      updatedAt: Date.now(),
    };
    return { ...prev, [id]: next };
  }
  const fromSubagent = Boolean(ev.parent_task_id) || (Boolean(ev.agent_task_id) && ev.agent_task_id !== id);
  const draft: StreamDraft = prev[id] ?? {
    task_id: id,
    role: fromSubagent ? "lead" : ev.role || "lead",
    thread_root_id: ev.thread_root_id ?? null,
    text: "",
    thinking: "",
    activities: [],
    steers: [],
    seq: 0,
    updatedAt: Date.now(),
  };
  const cur: StreamDraft = {
    ...draft,
    started_at: draft.started_at ?? ev.run_started_at,
    serverClockOffsetMs: clockOffsetAfter(ev, draft.serverClockOffsetMs),
  };
  const decided = applyRunEvent({ prev, ev, id, fromSubagent, cur });
  if (decided !== undefined) return decided;
  if (ev.kind === "steer" && ev.steer_id) {
    const idx = cur.steers.findIndex((s) => s.steer_id === ev.steer_id);
    const item = {
      steer_id: ev.steer_id,
      author: ev.author ?? "",
      text: ev.text ?? "",
      mode: ev.mode,
      applied: Boolean(ev.applied),
    };
    const nextSteers =
      idx >= 0 ? cur.steers.map((s, i) => (i === idx ? { ...s, ...item } : s)) : [...cur.steers, item];
    return {
      ...prev,
      [id]: { ...cur, steers: nextSteers, updatedAt: Date.now() },
    };
  }
  return prev;
}

export function activeRoomRun(
  streams: Pick<StreamDraft, "task_id" | "thread_root_id">[],
  tasks: SpaceTaskSummary[],
  me: string,
): string | null {
  const byId = new Map(tasks.map((t) => [t.task_id, t]));
  const shown = streams.filter((d) => !d.thread_root_id && !byId.get(d.task_id)?.thread_root_id);
  const mine = shown.find((d) => byId.get(d.task_id)?.requested_by === me);
  if (mine ?? shown[0]) return (mine ?? shown[0])!.task_id;
  const running = tasks.find(
    (t) =>
      !t.thread_root_id &&
      t.requested_by === me &&
      !["done", "completed", "failed", "cancelled", "canceled"].includes(t.status),
  );
  return running?.task_id ?? null;
}

function compareMessages(a: Message, b: Message): number {
  const ta = Date.parse(a.created_at);
  const tb = Date.parse(b.created_at);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  return a.message_id < b.message_id ? -1 : a.message_id > b.message_id ? 1 : 0;
}

function mergeIncrementalMessages(prev: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return prev;
  const byId = new Map<string, Message>();
  for (const m of prev) byId.set(m.message_id, m);
  let changed = false;
  for (const m of incoming) {
    const existing = byId.get(m.message_id);
    if (!existing) {
      byId.set(m.message_id, m);
      changed = true;
    } else if (
      existing.reply_count !== m.reply_count ||
      existing.last_reply_at !== m.last_reply_at ||
      existing.last_reply_by !== m.last_reply_by ||
      existing.created_at !== m.created_at ||
      existing.body !== m.body
    ) {
      byId.set(m.message_id, { ...existing, ...m });
      changed = true;
    }
  }
  if (!changed) return prev;
  return Array.from(byId.values()).sort(compareMessages);
}

const STARTERS: Record<
  "personal" | "private" | "division",
  { title: string; subtitle: string; role: AgentRole; prompt: string }[]
> = {
  personal: [
    {
      title: "Synthesize uploaded filings",
      subtitle: "Cross-check PDFs & spreadsheets with cited passages",
      role: "researcher",
      prompt:
        "Summarize the key financial highlights, risks, and open questions across the files and warehouse records available to me, citing each source.",
    },
    {
      title: "Run sandbox sensitivity model",
      subtitle: "Build a Python scenario table & interactive chart",
      role: "analyst",
      prompt:
        "Using the Python sandbox, build a base / downside / upside sensitivity table and render a comparison chart artifact.",
    },
    {
      title: "Draft executive memo",
      subtitle: "Create a structured DOCX brief ready for review",
      role: "lead",
      prompt:
        "Draft an executive decision memo covering thesis, key metrics, downside risks, and recommended next steps with citations.",
    },
  ],
  private: [
    {
      title: "Room deal briefing",
      subtitle: "Pull warehouse & research facts cleared for every member",
      role: "researcher",
      prompt:
        "Compile a briefing using only sources permitted for everyone in this space, highlighting key exposures and open risks.",
    },
    {
      title: "Model & chart in sandbox",
      subtitle: "Produce shareable interactive charts or Excel workbooks",
      role: "analyst",
      prompt:
        "Analyze our uploaded room files in the Python sandbox and generate an interactive chart artifact.",
    },
    {
      title: "Audit claims & citations",
      subtitle: "Verify numbers against live sources before sharing",
      role: "reviewer",
      prompt:
        "Audit our pinned notes and latest files for unsupported claims, missing citations, or calculation discrepancies.",
    },
  ],
  division: [
    {
      title: "Division exposure snapshot",
      subtitle: "Aggregate live division metrics and flag anomalies",
      role: "researcher",
      prompt:
        "Summarize current division exposures and flag any material changes or policy alerts with citations.",
    },
    {
      title: "Scenario stress test",
      subtitle: "Quantify tail-risk impact in Python sandbox",
      role: "analyst",
      prompt:
        "Run a stress-test comparison in the Python sandbox and output a chart plus structured findings.",
    },
    {
      title: "Compliance & policy check",
      subtitle: "Review deliverables before external export",
      role: "reviewer",
      prompt: "Check our latest division artifacts for citation coverage and export-readiness.",
    },
  ],
};

type UseTabVisibleOptions = {
  onConsumedPrompt: (() => void) | undefined;
  onRefreshSpaces: () => void;
  onClearFocusMessage: (() => void) | undefined;
  onAuthExpired: () => void;
  onSpaceMissing: (() => void) | undefined;
};

function useTabVisible({
  onConsumedPrompt,
  onRefreshSpaces,
  onClearFocusMessage,
  onAuthExpired,
  onSpaceMissing,
}: UseTabVisibleOptions) {
  const [tabVisible, setTabVisible] = useState<boolean>(
    () => typeof document === "undefined" || document.visibilityState === "visible",
  );
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  const callbacksRef = useRef({
    onRefreshSpaces,
    onAuthExpired,
    onSpaceMissing,
    onClearFocusMessage,
    onConsumedPrompt,
  });
  callbacksRef.current = {
    onRefreshSpaces,
    onAuthExpired,
    onSpaceMissing,
    onClearFocusMessage,
    onConsumedPrompt,
  };
  return { tabVisible, callbacksRef };
}

type UseModelPreferenceOptions = {
  spaceId: string;
  pendingPrompt: { id: number; text: string; skill?: Skill; send?: boolean } | null | undefined;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  ref: ForwardedRef<SpaceViewHandle>;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
};

function useModelPreference({
  spaceId,
  pendingPrompt,
  me,
  modelsCatalog,
  ref,
  callbacksRef,
}: UseModelPreferenceOptions) {
  const { preferences: userPrefs } = useUserPreferences();
  const provider = modelsCatalog?.provider ?? "openrouter";
  const resolveEffectiveModelPref = useCallback((): ThreadModelPref => {
    const saved = loadThreadModelPref(me, spaceId, provider);
    let fallbackModel: string | null = null;
    const rawDefault = userPrefs.default_model.trim();
    if (rawDefault && provider !== "scripted") {
      const savedProvider =
        typeof userPrefs.extras?.default_model_provider === "string"
          ? userPrefs.extras.default_model_provider
          : "";
      const providerMatches = !savedProvider || savedProvider === provider;
      if (providerMatches) {
        fallbackModel = rawDefault;
      }
    }
    const enabled = (id: string | null) =>
      id && (!modelsCatalog || modelsCatalog.models.some((m) => m.id === id)) ? id : null;
    return {
      provider,
      modelId: enabled(saved.modelId) ?? enabled(fallbackModel),
      thinkingLevel: saved.thinkingLevel ?? (userPrefs.default_thinking || null),
    };
  }, [
    me,
    spaceId,
    provider,
    modelsCatalog,
    userPrefs.default_model,
    userPrefs.default_thinking,
    userPrefs.extras?.default_model_provider,
  ]);
  const [modelPref, setModelPref] = useState<ThreadModelPref>(resolveEffectiveModelPref);
  useEffect(() => {
    setModelPref(resolveEffectiveModelPref());
  }, [resolveEffectiveModelPref]);
  const handleModelPrefChange = (next: ThreadModelPref) => {
    setModelPref(next);
    saveThreadModelPref(me, spaceId, next);
  };
  const composerRef = useRef<SpaceComposerHandle>(null);
  const liveRef = useRef<LiveHandle | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      reconnectLive: () => liveRef.current?.reconnect(),
      prefillPrompt: (prompt: string) => {
        composerRef.current?.setPromptAndFocus(prompt);
      },
    }),
    [],
  );
  useEffect(() => {
    if ((!pendingPrompt?.text && !pendingPrompt?.skill) || pendingPrompt.send) return;
    const timer = window.setTimeout(() => {
      if (pendingPrompt.skill) composerRef.current?.startSkill(pendingPrompt.skill);
      else composerRef.current?.setPromptAndFocus(pendingPrompt.text);
      callbacksRef.current.onConsumedPrompt?.();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [pendingPrompt?.id, pendingPrompt?.text, pendingPrompt?.skill]);
  const highlightTimerRef = useRef<number | undefined>(undefined);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const flashHighlight = useCallback((messageId: string) => {
    window.clearTimeout(highlightTimerRef.current);
    setHighlightedMessageId(messageId);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMessageId((cur) => (cur === messageId ? null : cur));
    }, 3600);
  }, []);
  useEffect(() => () => window.clearTimeout(highlightTimerRef.current), []);
  const feedListRef = useRef<MessageFeedHandle>(null);
  const scrollToBottom = useCallback((force = false) => {
    feedListRef.current?.scrollToBottom(force);
  }, []);
  return {
    modelPref,
    handleModelPrefChange,
    composerRef,
    liveRef,
    highlightedMessageId,
    setHighlightedMessageId,
    flashHighlight,
    feedListRef,
    scrollToBottom,
  };
}

type UseSecondaryDataOptions = {
  room: ReturnType<typeof useRoomState>;
  lastSpaceIdRef: RefObject<string>;
};

function useSecondaryData({ room, lastSpaceIdRef }: UseSecondaryDataOptions) {
  const {
    setFiles,
    filesRef,
    setMemories,
    memoriesRef,
    setApprovals,
    approvalsRef,
    setTasks,
    setMemoriesLoaded,
    setBindings,
    setSkills,
    setFreshTasksOf,
  } = room;

  const loadSecondaryData = useCallback((sid: string, ep: number, opts?: { skipTasks?: boolean }) => {
    const calls: Promise<unknown>[] = [
      api.artifacts(sid).then((f) => {
        if (lastSpaceIdRef.current !== sid) return;
        filesRef.current = f;
        setFiles(f);
        setCachedSpace(sid, { files: f }, ep);
      }),
      api.memories(sid).then((m) => {
        if (lastSpaceIdRef.current !== sid) return;
        memoriesRef.current = m;
        setMemories(m);
        setMemoriesLoaded(true);
        setCachedSpace(sid, { memories: m }, ep);
      }),
      api.approvals().then((a) => {
        if (lastSpaceIdRef.current !== sid) return;
        const scoped = a.filter((x) => !x.space_id || x.space_id === sid);
        approvalsRef.current = scoped;
        setApprovals(scoped);
      }),
      api.channelBindings(sid).then((b) => {
        if (lastSpaceIdRef.current !== sid) return;
        setBindings(b);
        setCachedSpace(sid, { bindings: b }, ep);
      }),
      api.skills(sid).then((sk) => {
        if (lastSpaceIdRef.current !== sid) return;
        setSkills(sk);
        setCachedSpace(sid, { skills: sk }, ep);
      }),
    ];
    if (!opts?.skipTasks) {
      calls.push(
        api.spaceTasks(sid).then((t) => {
          if (lastSpaceIdRef.current !== sid) return;
          setTasks(t);
          setFreshTasksOf(sid);
          setCachedSpace(sid, { tasks: t }, ep);
        }),
      );
    }
    void Promise.allSettled(calls);
  }, []);
  const refreshTasks = useCallback((sid: string) => {
    const ep = getCacheEpoch();
    void api
      .spaceTasks(sid)
      .then((t) => {
        if (lastSpaceIdRef.current !== sid) return;
        setTasks(t);
        setFreshTasksOf(sid);
        setCachedSpace(sid, { tasks: t }, ep);
      })
      .catch(() => undefined);
  }, []);
  return { loadSecondaryData, refreshTasks };
}

type UseActiveArtifactOptions = {
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
};

function useActiveArtifact({
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
}: UseActiveArtifactOptions) {
  const [activeArtifact, setActiveArtifact] = useState<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>(() => {
    if (!initialArtifactId) return null;
    const urlParams = new URLSearchParams(window.location.search);
    return {
      id: initialArtifactId,
      page: initialArtifactPage ?? null,
      highlight: initialArtifactHighlight ?? null,
      commentId: initialArtifactCommentId ?? urlParams.get("comment"),
      reviewId: initialArtifactReviewId ?? urlParams.get("review"),
    };
  });
  return { activeArtifact, setActiveArtifact };
}

type UseSpaceRefreshOptions = {
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loading: ReturnType<typeof useLoadingState>;
  cancelPendingSendRefresh: (taskId: string) => void;
  loadSecondaryData: (sid: string, ep: number, opts?: { skipTasks?: boolean }) => void;
};

function useSpaceRefresh({
  callbacksRef,
  room,
  paging,
  loading,
  cancelPendingSendRefresh,
  loadSecondaryData,
}: UseSpaceRefreshOptions) {
  const { messagesRef, setMessages, setSpace } = room;
  const { olderCursorRef, setOlderCursor, newerCursorRef } = paging;
  const { sendFallbackTimersRef, lastSpaceIdRef, setLoadingSpace, setLoadError, spaceFetchSeqRef } = loading;

  const refreshSpaceData = useCallback(
    async (sid: string) => {
      const ep = getCacheEpoch();
      const spaceSeq = ++spaceFetchSeqRef.current;
      try {
        const [sp, latest] = await Promise.all([api.space(sid), searchApi.messagesPage(sid, { limit: 60 })]);
        if (lastSpaceIdRef.current !== sid) return;
        if (spaceFetchSeqRef.current === spaceSeq) {
          setSpace(sp);
          setCachedSpace(sid, { space: sp }, ep);
        }
        setLoadingSpace(false);
        setLoadError(undefined);

        if (newerCursorRef.current === null) {
          const cur = messagesRef.current;
          const existingIds = new Set(cur.map((m) => m.message_id));
          const touchesLoaded = cur.length > 0 && latest.messages.some((m) => existingIds.has(m.message_id));
          const shouldResetToLatest = cur.length === 0 || (latest.messages.length > 0 && !touchesLoaded);
          if (shouldResetToLatest) {
            setMessages(latest.messages);
            setOlderCursor(latest.older);
            olderCursorRef.current = latest.older;
            setCachedSpace(sid, { messages: latest.messages, olderCursor: latest.older }, ep);
          } else {
            setMessages((prev) => {
              let accepted = latest.messages;
              if (prev.length > 0 && olderCursorRef.current !== null) {
                const prevIds = new Set(prev.map((m) => m.message_id));
                const oldestLoaded = prev[0]!;
                accepted = latest.messages.filter(
                  (m) => prevIds.has(m.message_id) || compareMessages(m, oldestLoaded) >= 0,
                );
              }
              const merged = mergeIncrementalMessages(prev, accepted);
              setCachedSpace(
                sid,
                { messages: merged.slice(-60), olderCursor: olderCursorRef.current ?? latest.older },
                ep,
              );
              return merged;
            });
          }
        } else {
          setMessages((prev) => {
            const existingIds = new Set(prev.map((m) => m.message_id));
            const overlapping = latest.messages.filter((m) => existingIds.has(m.message_id));
            return overlapping.length > 0 ? mergeIncrementalMessages(prev, overlapping) : prev;
          });
        }
        loadSecondaryData(sid, ep);
      } catch (err: any) {
        if (lastSpaceIdRef.current !== sid) return;
        if (err?.status === 401) {
          callbacksRef.current.onAuthExpired();
          return;
        }
        if (err?.status === 404 || err?.status === 403) {
          setLoadError("This space is not available.");
          callbacksRef.current.onSpaceMissing?.();
        }
      }
    },
    [loadSecondaryData],
  );
  const scheduleSendFallbackRefresh = useCallback(
    (sid: string, taskId: string) => {
      cancelPendingSendRefresh(taskId);
      const timer = window.setTimeout(() => {
        sendFallbackTimersRef.current.delete(taskId);
        if (lastSpaceIdRef.current === sid) void refreshSpaceData(sid);
      }, 1200);
      sendFallbackTimersRef.current.set(taskId, timer);
    },
    [cancelPendingSendRefresh, refreshSpaceData],
  );
  return { refreshSpaceData, scheduleSendFallbackRefresh };
}

type UseOlderMessagesOptions = {
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  paging: ReturnType<typeof usePagingState>;
  feedListRef: RefObject<MessageFeedHandle | null>;
  lastSpaceIdRef: RefObject<string>;
};

function useOlderMessages({
  callbacksRef,
  setMessages,
  paging,
  feedListRef,
  lastSpaceIdRef,
}: UseOlderMessagesOptions) {
  const { olderCursorRef, setOlderCursor, loadingOlderRef, setLoadingOlder, pageSeqRef, setPagingError } =
    paging;

  const loadOlder = useCallback(async () => {
    const cursor = olderCursorRef.current;
    if (!cursor || loadingOlderRef.current) return;
    const sid = lastSpaceIdRef.current;
    const seq = pageSeqRef.current;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    setPagingError(null);
    try {
      const page = await searchApi.messagesPage(sid, { before: cursor, limit: 60 });
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      feedListRef.current?.captureAnchor();
      setMessages((prev) => mergeIncrementalMessages(prev, page.messages));
      setOlderCursor(page.older);
    } catch (err: any) {
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      if (err?.status === 401) {
        callbacksRef.current.onAuthExpired();
      } else {
        setPagingError((err as Error).message || "Could not load older messages.");
      }
    } finally {
      if (lastSpaceIdRef.current === sid) {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      }
    }
  }, []);
  return loadOlder;
}

type UseNewerMessagesOptions = {
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  paging: ReturnType<typeof usePagingState>;
  feedListRef: RefObject<MessageFeedHandle | null>;
  lastSpaceIdRef: RefObject<string>;
  setFocusNotice: Dispatch<SetStateAction<string | null>>;
};

function useNewerMessages({
  callbacksRef,
  setMessages,
  paging,
  feedListRef,
  lastSpaceIdRef,
  setFocusNotice,
}: UseNewerMessagesOptions) {
  const {
    setOlderCursor,
    newerCursorRef,
    setNewerCursor,
    loadingNewerRef,
    setLoadingNewer,
    pageSeqRef,
    setLoadingPage,
    setPagingError,
    setPendingLiveCount,
  } = paging;

  const loadNewer = useCallback(async () => {
    const cursor = newerCursorRef.current;
    if (!cursor || loadingNewerRef.current) return;
    const sid = lastSpaceIdRef.current;
    const seq = pageSeqRef.current;
    loadingNewerRef.current = true;
    setLoadingNewer(true);
    setPagingError(null);
    try {
      const page = await searchApi.messagesPage(sid, { after: cursor, limit: 60 });
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      setMessages((prev) => mergeIncrementalMessages(prev, page.messages));
      setNewerCursor(page.newer);
      if (page.newer === null) {
        setPendingLiveCount(0);
        callbacksRef.current.onClearFocusMessage?.();
      }
    } catch (err: any) {
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      if (err?.status === 401) {
        callbacksRef.current.onAuthExpired();
      } else {
        setPagingError((err as Error).message || "Could not load newer messages.");
      }
    } finally {
      if (lastSpaceIdRef.current === sid) {
        loadingNewerRef.current = false;
        setLoadingNewer(false);
      }
    }
  }, []);
  const handledFocusRef = useRef<string | null>(null);
  const jumpToLatest = useCallback(async () => {
    const sid = lastSpaceIdRef.current;
    const seq = ++pageSeqRef.current;
    handledFocusRef.current = null;
    setFocusNotice(null);
    setPagingError(null);
    setLoadingPage(true);
    callbacksRef.current.onClearFocusMessage?.();
    try {
      const latest = await searchApi.messagesPage(sid, { limit: 60 });
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      setMessages(latest.messages);
      setOlderCursor(latest.older);
      setNewerCursor(null);
      setPendingLiveCount(0);
      setLoadingPage(false);
      feedListRef.current?.scrollToBottom(true);
    } catch (err: any) {
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      setLoadingPage(false);
      if (err?.status === 401) callbacksRef.current.onAuthExpired();
      else setPagingError((err as Error).message || "Could not load latest messages.");
    }
  }, []);
  return { loadNewer, handledFocusRef, jumpToLatest };
}

function useThreadReadMarks(
  spaceId: string,
  me: string,
  onMarkThreadRead: ((spaceId: string, threadRootId: string) => void) | undefined,
  threadRoot: Message | null,
) {
  const [threadSeen, setThreadSeen] = useState<Record<string, string>>({});
  const threadMarkedRef = useRef<Record<string, string>>({});
  const markThreadSeen = useCallback(
    (rootId: string, stamp?: string | null) => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const ts = stamp || new Date().toISOString();
      setThreadSeen((prev) => {
        if (prev[rootId] && prev[rootId]! >= ts) return prev;
        return { ...prev, [rootId]: ts };
      });
      if (!threadMarkedRef.current[rootId] || threadMarkedRef.current[rootId]! < ts) {
        threadMarkedRef.current[rootId] = ts;
        onMarkThreadRead?.(spaceId, rootId);
      }
    },
    [onMarkThreadRead, spaceId],
  );
  const isThreadUnread = useCallback(
    (m: Message) => {
      if (!m.reply_count || !m.last_reply_at) return false;
      if (threadRoot?.message_id === m.message_id) return false;
      if (m.last_reply_by === me) return false;
      const localSeen = threadSeen[m.message_id];
      const serverSeen = m.thread_read_at ?? undefined;
      const seen =
        localSeen && serverSeen
          ? localSeen > serverSeen
            ? localSeen
            : serverSeen
          : (localSeen ?? serverSeen);
      return !seen || m.last_reply_at > seen;
    },
    [me, threadRoot?.message_id, threadSeen],
  );
  return { markThreadSeen, isThreadUnread };
}

type MergeIncomingMessagesOptions = {
  spaceId: string;
  messagesRef: RefObject<Message[]>;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  olderCursorRef: RefObject<string | null>;
  scrollToBottom: (force?: boolean) => void;
  refreshSpaceData: (sid: string) => Promise<void>;
  u: LiveUpdate;
  ep: number;
};

function mergeIncomingMessages({
  spaceId,
  messagesRef,
  setMessages,
  olderCursorRef,
  scrollToBottom,
  refreshSpaceData,
  u,
  ep,
}: MergeIncomingMessagesOptions) {
  const cur = messagesRef.current;
  const curIds = new Set(cur.map((m) => m.message_id));
  const touchesLoaded = cur.length > 0 && u.messages!.some((m) => curIds.has(m.message_id));
  if (cur.length > 0 && u.messages!.length >= 60 && !touchesLoaded) {
    void refreshSpaceData(spaceId);
  } else {
    setMessages((prev) => {
      let accepted = u.messages!;
      if (prev.length > 0 && olderCursorRef.current !== null) {
        const byId = new Set(prev.map((m) => m.message_id));
        const oldestLoaded = prev[0]!;
        accepted = u.messages!.filter((m) => byId.has(m.message_id) || compareMessages(m, oldestLoaded) >= 0);
      }
      const merged = mergeIncrementalMessages(prev, accepted);
      setCachedSpace(spaceId, { messages: merged.slice(-60), olderCursor: olderCursorRef.current }, ep);
      return merged;
    });
    scrollToBottom();
  }
}

type ClearAnsweredStreamsOptions = {
  spaceId: string;
  me: string;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>;
  refreshTasks: (sid: string) => void;
  u: LiveUpdate;
};

function clearAnsweredStreams({
  spaceId,
  me,
  callbacksRef,
  setStreams,
  refreshTasks,
  u,
}: ClearAnsweredStreamsOptions) {
  const answeredTaskIds = new Set(
    u.messages!.filter((m) => m.kind === "agent" && m.task_id).map((m) => m.task_id!),
  );
  if (answeredTaskIds.size > 0) {
    setStreams((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const tid of answeredTaskIds) {
        if (tid in next) {
          delete next[tid];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    for (const tid of answeredTaskIds) {
      clearRecentRoomTask(me, spaceId, tid);
    }
    refreshTasks(spaceId);
    callbacksRef.current.onRefreshSpaces();
  }
}

type ApplySpaceEventOptions = {
  spaceId: string;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  spaceEpochRef: RefObject<number | null>;
  setSpace: Dispatch<SetStateAction<SpaceDetail | undefined>>;
  lastSpaceIdRef: RefObject<string>;
  spaceFetchSeqRef: RefObject<number>;
  u: LiveUpdate;
  ep: number;
  clearRevokedSpace: () => void;
};

function applySpaceEvent({
  spaceId,
  callbacksRef,
  spaceEpochRef,
  setSpace,
  lastSpaceIdRef,
  spaceFetchSeqRef,
  u,
  ep,
  clearRevokedSpace,
}: ApplySpaceEventOptions) {
  if (u.space_event?.kind === "renamed") {
    const spaceSeq = ++spaceFetchSeqRef.current;
    void api
      .space(spaceId)
      .then((sp) => {
        if (lastSpaceIdRef.current !== spaceId || spaceFetchSeqRef.current !== spaceSeq) return;
        setSpace(sp);
        setCachedSpace(spaceId, { space: sp }, ep);
      })
      .catch(() => undefined);
    callbacksRef.current.onRefreshSpaces();
  }
  const roomChanged =
    u.space_event?.kind === "epoch" ||
    Boolean(
      u.messages?.some(
        (m) => m.kind === "event" && spaceEpochRef.current !== null && m.epoch > spaceEpochRef.current,
      ),
    );
  if (roomChanged) {
    clearArtifactBytesCache();
    invalidateArtifactDetail();
    const spaceSeq = ++spaceFetchSeqRef.current;
    void api
      .space(spaceId)
      .then((sp) => {
        if (lastSpaceIdRef.current !== spaceId || spaceFetchSeqRef.current !== spaceSeq) return;
        setSpace(sp);
        setCachedSpace(spaceId, { space: sp }, ep);
      })
      .catch((err) => {
        if (lastSpaceIdRef.current !== spaceId) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          clearRevokedSpace();
        }
      });
    callbacksRef.current.onRefreshSpaces();
  }
}

type UseOpenQuestionsOptions = {
  spaceId: string;
  me: string;
  roomUnread: RoomUnread | undefined;
  onMarkRoomRead: ((spaceId: string, messageId?: string) => void) | undefined;
  tabVisible: boolean;
  messages: Message[];
  olderCursor: string | null;
  newerCursor: string | null;
  space: SpaceDetail | undefined;
  marks: ReturnType<typeof useUnreadMarks>;
};

function useOpenQuestions({
  spaceId,
  me,
  roomUnread,
  onMarkRoomRead,
  tabVisible,
  messages,
  olderCursor,
  newerCursor,
  space,
  marks,
}: UseOpenQuestionsOptions) {
  const { manualUnreadRef, lastMarkedMsgRef, capturedUnreadSpaceRef, newSinceAt, setNewSinceAt } = marks;

  useEffect(() => {
    if (
      capturedUnreadSpaceRef.current !== spaceId &&
      roomUnread &&
      (roomUnread.unread > 0 || roomUnread.marked_unread)
    ) {
      capturedUnreadSpaceRef.current = spaceId;
      setNewSinceAt(roomUnread.last_read_at);
    }
    if (
      !tabVisible ||
      (typeof document !== "undefined" && document.visibilityState !== "visible") ||
      !space ||
      space.space_id !== spaceId ||
      manualUnreadRef.current ||
      newerCursor !== null
    ) {
      return;
    }
    const feedMsgs = messages.filter(
      (m) => !m.thread_root_id && (m.kind === "chat" || m.kind === "task" || m.kind === "agent"),
    );
    const latest = feedMsgs[feedMsgs.length - 1];
    const latestKey = `${spaceId}:${latest?.message_id ?? "empty"}`;
    const hasAnyUnread = Boolean(
      roomUnread && (roomUnread.unread > 0 || roomUnread.mentions > 0 || roomUnread.marked_unread),
    );
    if (!hasAnyUnread && (!latest || latest.author === me || lastMarkedMsgRef.current === latestKey)) {
      return;
    }
    lastMarkedMsgRef.current = latestKey;
    onMarkRoomRead?.(spaceId, latest?.message_id);
  }, [tabVisible, space, spaceId, messages, newerCursor, roomUnread, me, onMarkRoomRead]);
  const openQuestions = useMemo(
    () => messages.filter((m) => m.kind === "question" && m.body.status === "pending"),
    [messages],
  );
  const firstUnreadMessageId = useMemo(() => {
    if (!newSinceAt) return null;
    const feedMsgs = messages.filter(
      (m) => !m.thread_root_id && (m.kind === "chat" || m.kind === "task" || m.kind === "agent"),
    );
    if (feedMsgs.length === 0) return null;
    if (olderCursor !== null && feedMsgs[0]!.created_at > newSinceAt) {
      return null;
    }
    const hit = feedMsgs.find((m) => m.author !== me && m.created_at > newSinceAt);
    return hit?.message_id ?? null;
  }, [messages, newSinceAt, me, olderCursor]);
  return { openQuestions, firstUnreadMessageId };
}

type UseTaskStreamsOptions = {
  room: ReturnType<typeof useRoomState>;
  threadRoot: Message | null;
};

function useTaskStreams({ room, threadRoot }: UseTaskStreamsOptions) {
  const { messages, memories, streams, tasks } = room;

  const taskStatusMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of tasks) map[t.task_id] = t.status;
    return map;
  }, [tasks]);
  const taskDurations = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of tasks) {
      const ms =
        typeof t.usage?.latency_ms === "number" && Number.isFinite(t.usage.latency_ms)
          ? t.usage.latency_ms
          : t.created_at && t.ended_at
            ? Math.max(0, Date.parse(t.ended_at) - Date.parse(t.created_at))
            : undefined;
      if (ms !== undefined && Number.isFinite(ms)) map[t.task_id] = ms;
    }
    return map;
  }, [tasks]);
  const startOf = (taskId: string) => tasks.find((t) => t.task_id === taskId)?.created_at;
  const activeStreams = useMemo(() => Object.values(streams), [streams]);
  const mainStreams = useMemo(() => activeStreams.filter((d) => !d.thread_root_id), [activeStreams]);
  const threadStreams = useMemo(
    () => (threadRoot ? activeStreams.filter((d) => d.thread_root_id === threadRoot.message_id) : []),
    [activeStreams, threadRoot],
  );
  const liveThreadRoot = useMemo(() => {
    if (!threadRoot) return null;
    return messages.find((m) => m.message_id === threadRoot.message_id) ?? threadRoot;
  }, [messages, threadRoot]);
  const pinnedByMessageId = useMemo(() => {
    const map = new Map<string, RoomMemory>();
    for (const mem of memories) {
      if (mem.source_message_id && !map.has(mem.source_message_id)) {
        map.set(mem.source_message_id, mem);
      }
    }
    return map;
  }, [memories]);
  return {
    taskStatusMap,
    taskDurations,
    startOf,
    mainStreams,
    threadStreams,
    liveThreadRoot,
    pinnedByMessageId,
  };
}

async function resendQueuedSteer(
  dispatchSteerRef: RefObject<
    (
      targetSpaceId: string,
      targetTaskId: string | undefined,
      text: string,
      mode: "steer" | "follow_up",
      fallback: SteerFallbackPayload,
      retryEntry?: PendingRoomSend,
    ) => Promise<void>
  >,
  entry: PendingRoomSend,
  targetSpaceId: string,
) {
  await dispatchSteerRef.current(
    targetSpaceId,
    entry.steerTaskId,
    entry.text,
    entry.steerMode ?? "steer",
    {
      to: entry.to,
      asAgent: true,
      role: entry.role,
      stagedArtifacts: entry.stagedArtifacts,
      checkAnswer: entry.checkAnswer,
      skillMatch: entry.skillMatch,
    },
    entry,
  );
  return;
}

type DeliverQueuedSendOptions = {
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>;
  tasksRef: RefObject<SpaceTaskSummary[]>;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  entry: PendingRoomSend;
  targetSpaceId: string;
};

async function deliverQueuedSend({
  setStreams,
  tasksRef,
  scrollToBottom,
  lastSpaceIdRef,
  entry,
  targetSpaceId,
}: DeliverQueuedSendOptions) {
  if (entry.asAgent && entry.text && entry.files.length === 0 && entry.existingArtifactIds.length === 0) {
    const recentTid = getRecentRoomTask(entry.me, targetSpaceId);
    const taskKnownDone =
      recentTid &&
      tasksRef.current.some(
        (t) =>
          t.task_id === recentTid &&
          t.status !== "running" &&
          t.status !== "queued" &&
          t.status !== "pending",
      );
    if (recentTid && !taskKnownDone) {
      try {
        const res = await api.steerRun(recentTid, entry.text, "follow_up");
        const steerObj = res.steer;
        removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
        if (lastSpaceIdRef.current === targetSpaceId && steerObj) {
          setStreams((prev) =>
            reduceStreamEvent(prev, {
              type: "stream",
              kind: "steer",
              task_id: recentTid,
              space_id: targetSpaceId,
              steer_id: steerObj.steerId,
              author: steerObj.author || entry.me,
              text: steerObj.text || entry.text,
              mode: steerObj.mode || "follow_up",
              applied: Boolean(steerObj.applied),
            }),
          );
          scrollToBottom(true);
        }
        return undefined;
      } catch (steerErr) {
        if (steerErr instanceof ApiError && (steerErr.status === 404 || steerErr.status === 409)) {
          clearRecentRoomTask(entry.me, targetSpaceId, recentTid);
        } else {
          throw steerErr;
        }
      }
    }
  }

  const uploadedIds: string[] = [];
  if (entry.files.length > 0) {
    const post = !entry.asAgent && !entry.text;
    for (const f of entry.files) {
      const before = sentFilesCache.get(f);
      if (before && before.spaceId === targetSpaceId && before.post === post) {
        uploadedIds.push(before.artifactId);
        continue;
      }
      const up = await api.uploadFile(targetSpaceId, f, { postMessage: post });
      sentFilesCache.set(f, { spaceId: targetSpaceId, post, artifactId: up.artifact_id });
      uploadedIds.push(up.artifact_id);
    }
    updateRoomPendingSend(entry.me, targetSpaceId, entry.clientId, { status: "sending" });
  }

  const allArtifactIds = [...entry.existingArtifactIds, ...uploadedIds];
  return { allArtifactIds };
}

type UseSendMessageOptions = {
  spaceId: string;
  pendingPrompt: { id: number; text: string; skill?: Skill; send?: boolean } | null | undefined;
  me: string;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  newerCursorRef: RefObject<string | null>;
  scrollToBottom: (force?: boolean) => void;
  jumpToLatest: () => Promise<void>;
  runOptimisticSend: (entry: PendingRoomSend) => Promise<void>;
};

function useSendMessage({
  spaceId,
  pendingPrompt,
  me,
  callbacksRef,
  room,
  newerCursorRef,
  scrollToBottom,
  jumpToLatest,
  runOptimisticSend,
}: UseSendMessageOptions) {
  const { messagesRef, messages, files, tasks, space } = room;

  useEffect(() => {
    pruneRoomPendingSends(me, spaceId, (o) => {
      if (o.status !== "sent") return false;
      if (hasMatchingCanonicalMessage(o, messages)) return true;
      if (
        o.resolvedTaskId &&
        tasks.some((t) => t.task_id === o.resolvedTaskId) &&
        messages.length > 0 &&
        messages[0]!.created_at > o.createdAt
      ) {
        return true;
      }
      return false;
    });
  }, [me, spaceId, messages, tasks]);
  const handleSend = async (payload: {
    text: string;
    to: AudienceMode;
    asAgent: boolean;
    role: AgentRole;
    files: File[];
    stagedArtifacts: Artifact[];
    existingArtifactIds: string[];
    checkAnswer?: boolean;
  }): Promise<boolean> => {
    const fileById = new Map(files.map((f) => [f.artifact_id, f.title || f.name]));
    const stagedById = new Map(payload.stagedArtifacts.map((a) => [a.artifact_id, a.title || a.name]));
    const attachmentLabels = [
      ...payload.existingArtifactIds.map((id) => stagedById.get(id) || fileById.get(id) || "Attached file"),
      ...payload.files.map((f) => f.name),
    ];
    const entry: PendingRoomSend = {
      clientId: nextClientId("opt"),
      me,
      spaceId,
      kind: "send",
      text: payload.text,
      to: payload.to,
      asAgent: payload.asAgent,
      role: payload.role,
      files: payload.files,
      stagedArtifacts: payload.stagedArtifacts,
      existingArtifactIds: payload.existingArtifactIds,
      attachmentLabels,
      checkAnswer: payload.checkAnswer,
      createdAt: new Date().toISOString(),
      preExistingIds: new Set(messagesRef.current.map((m) => m.message_id)),
      status: payload.files.length > 0 ? "uploading" : "sending",
    };
    addRoomPendingSend(entry);
    if (newerCursorRef.current !== null) {
      void jumpToLatest();
    } else {
      scrollToBottom(true);
    }
    void runOptimisticSend(entry);
    return true;
  };
  const chatIsOpen = space?.space_id === spaceId;
  const sentPromptRef = useRef<number | null>(null);
  useEffect(() => {
    if (!pendingPrompt?.send || !chatIsOpen || sentPromptRef.current === pendingPrompt.id) return;
    sentPromptRef.current = pendingPrompt.id;
    void handleSend({
      text: pendingPrompt.text,
      to: "agent",
      asAgent: true,
      role: "lead",
      files: [],
      stagedArtifacts: [],
      existingArtifactIds: [],
    });
    callbacksRef.current.onConsumedPrompt?.();
  }, [pendingPrompt?.id, chatIsOpen]);
  return handleSend;
}

type UseSkillRunOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  newerCursorRef: RefObject<string | null>;
  modelPref: ThreadModelPref;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  refreshSpaceData: (sid: string) => Promise<void>;
  jumpToLatest: () => Promise<void>;
  setSending: Dispatch<SetStateAction<boolean>>;
};

function useSkillRun({
  spaceId,
  onRefreshSpaces,
  newerCursorRef,
  modelPref,
  scrollToBottom,
  lastSpaceIdRef,
  refreshSpaceData,
  jumpToLatest,
  setSending,
}: UseSkillRunOptions) {
  const handleRunSkill = async (payload: {
    skill: Skill;
    values: Record<string, string>;
    extraNote: string;
    files: File[];
    existingArtifactIds: string[];
  }): Promise<boolean> => {
    setSending(true);
    try {
      const artifactIds = [...payload.existingArtifactIds];
      for (const f of payload.files) {
        const before = sentFilesCache.get(f);
        if (before && before.spaceId === spaceId && !before.post) {
          artifactIds.push(before.artifactId);
          continue;
        }
        const up = await api.uploadFile(spaceId, f, { postMessage: false });
        sentFilesCache.set(f, { spaceId, post: false, artifactId: up.artifact_id });
        artifactIds.push(up.artifact_id);
      }
      await api.runSkill(payload.skill.skill_id, {
        space_id: spaceId,
        values: payload.values,
        extra_note: payload.extraNote || undefined,
        artifact_ids: artifactIds.length ? artifactIds : undefined,
        model_id: modelPref.modelId,
        thinking_level: modelPref.thinkingLevel,
      });
      for (const f of payload.files) sentFilesCache.delete(f);
      toast.success(`Started /${payload.skill.slug}`);
      if (lastSpaceIdRef.current === spaceId) {
        if (newerCursorRef.current !== null) {
          await jumpToLatest();
        } else {
          void refreshSpaceData(spaceId);
          scrollToBottom(true);
        }
      }
      onRefreshSpaces();
      return true;
    } catch (err) {
      toast.error((err as Error).message || "Could not use the skill");
      return false;
    } finally {
      setSending(false);
    }
  };
  return handleRunSkill;
}

type UseSteeringOptions = {
  spaceId: string;
  me: string;
  room: ReturnType<typeof useRoomState>;
  newerCursorRef: RefObject<string | null>;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  refreshTasks: (sid: string) => void;
  jumpToLatest: () => Promise<void>;
  activeTaskId: string | null;
  dispatchSteerRef: RefObject<
    (
      targetSpaceId: string,
      targetTaskId: string | undefined,
      text: string,
      mode: "steer" | "follow_up",
      fallback: SteerFallbackPayload,
      retryEntry?: PendingRoomSend,
    ) => Promise<void>
  >;
  runOptimisticSend: (entry: PendingRoomSend) => Promise<void>;
};

type CreateSteerEntryOptions = {
  me: string;
  messagesRef: RefObject<Message[]>;
  lastSpaceIdRef: RefObject<string>;
  targetSpaceId: string;
  text: string;
  fallback: SteerFallbackPayload;
  retryEntry: PendingRoomSend | undefined;
};

function createSteerEntry({
  me,
  messagesRef,
  lastSpaceIdRef,
  targetSpaceId,
  text,
  fallback,
  retryEntry,
}: CreateSteerEntryOptions) {
  if (retryEntry) {
    removeRoomPendingSend(retryEntry.me, targetSpaceId, retryEntry.clientId);
  }
  if (fallback.stagedArtifacts.length > 0) {
    removeSent(roomDraftKey(me, targetSpaceId), {
      text: "",
      files: [],
      artifacts: fallback.stagedArtifacts,
    });
  }
  const entry: PendingRoomSend = {
    clientId: nextClientId("opt"),
    me,
    spaceId: targetSpaceId,
    kind: "send",
    text,
    to: fallback.to,
    asAgent: true,
    role: fallback.role,
    files: [],
    stagedArtifacts: fallback.stagedArtifacts,
    existingArtifactIds: fallback.stagedArtifacts.map((a) => a.artifact_id),
    attachmentLabels: fallback.stagedArtifacts.map((a) => a.title || a.name),
    checkAnswer: fallback.checkAnswer,
    skillMatch: fallback.skillMatch,
    createdAt: new Date().toISOString(),
    preExistingIds: new Set(
      lastSpaceIdRef.current === targetSpaceId ? messagesRef.current.map((m) => m.message_id) : [],
    ),
    status: "sending",
  };
  addRoomPendingSend(entry);
  return entry;
}

type SendSteerOptions = {
  me: string;
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>;
  lastSpaceIdRef: RefObject<string>;
  targetSpaceId: string;
  targetTaskId: string;
  text: string;
  mode: "steer" | "follow_up";
  retryEntry: PendingRoomSend | undefined;
  tempSteerId: string;
};

async function sendSteer({
  me,
  setStreams,
  lastSpaceIdRef,
  targetSpaceId,
  targetTaskId,
  text,
  mode,
  retryEntry,
  tempSteerId,
}: SendSteerOptions) {
  const res = await api.steerRun(targetTaskId, text, mode === "follow_up" ? "follow_up" : undefined);
  if (retryEntry) {
    removeRoomPendingSend(retryEntry.me, targetSpaceId, retryEntry.clientId);
  }
  const steerObj = res.steer;
  if (lastSpaceIdRef.current === targetSpaceId) {
    setStreams((prev) => {
      const cur = prev[targetTaskId];
      const realId = steerObj?.steerId;
      const realItem = {
        steer_id: realId || tempSteerId,
        author: steerObj?.author || me,
        text: steerObj?.text || text,
        mode: steerObj?.mode || mode,
        applied: Boolean(steerObj?.applied),
      };
      if (!cur) {
        return reduceStreamEvent(prev, {
          type: "stream",
          kind: "steer",
          task_id: targetTaskId,
          space_id: targetSpaceId,
          steer_id: realItem.steer_id,
          author: realItem.author,
          text: realItem.text,
          mode: realItem.mode,
          applied: realItem.applied,
        });
      }
      const withoutTemp = cur.steers.filter((s) => s.steer_id !== tempSteerId);
      const existingIdx = realId ? withoutTemp.findIndex((s) => s.steer_id === realId) : -1;
      const nextSteers =
        existingIdx >= 0
          ? withoutTemp.map((s, i) => (i === existingIdx ? { ...s, ...realItem } : s))
          : [...withoutTemp, realItem];
      return { ...prev, [targetTaskId]: { ...cur, steers: nextSteers } };
    });
  }
}

function dropFailedSteer(
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>,
  targetTaskId: string,
  tempSteerId: string,
  hadStreamBefore: boolean,
) {
  setStreams((prev) => {
    const cur = prev[targetTaskId];
    if (!cur) return prev;
    const remainingSteers = cur.steers.filter((s) => s.steer_id !== tempSteerId);
    const isEmptyDraft =
      !hadStreamBefore &&
      !cur.text &&
      !cur.thinking &&
      cur.activities.length === 0 &&
      remainingSteers.length === 0;
    if (isEmptyDraft) {
      const next = { ...prev };
      delete next[targetTaskId];
      return next;
    }
    return { ...prev, [targetTaskId]: { ...cur, steers: remainingSteers } };
  });
}

function useSteering({
  spaceId,
  me,
  room,
  newerCursorRef,
  scrollToBottom,
  lastSpaceIdRef,
  refreshTasks,
  jumpToLatest,
  activeTaskId,
  dispatchSteerRef,
  runOptimisticSend,
}: UseSteeringOptions) {
  const { messagesRef, setStreams, streamsRef, setTasks } = room;

  const dispatchSteer = useCallback(
    async (
      targetSpaceId: string,
      targetTaskId: string | undefined,
      text: string,
      mode: "steer" | "follow_up",
      fallback: SteerFallbackPayload,
      retryEntry?: PendingRoomSend,
    ) => {
      const sendFallbackToTargetSpace = () => {
        const entry = createSteerEntry({
          me,
          messagesRef,
          lastSpaceIdRef,
          targetSpaceId,
          text,
          fallback,
          retryEntry,
        });
        if (lastSpaceIdRef.current === targetSpaceId) {
          if (newerCursorRef.current !== null) void jumpToLatest();
          else scrollToBottom(true);
        }
        void runOptimisticSend(entry);
      };

      if (!targetTaskId) {
        sendFallbackToTargetSpace();
        return;
      }

      const tempSteerId = nextClientId("opt_steer");
      const hadStreamBefore = Boolean(streamsRef.current[targetTaskId]);
      if (lastSpaceIdRef.current === targetSpaceId) {
        setStreams((prev) =>
          reduceStreamEvent(prev, {
            type: "stream",
            kind: "steer",
            task_id: targetTaskId,
            space_id: targetSpaceId,
            steer_id: tempSteerId,
            author: me,
            text,
            mode,
            applied: false,
          }),
        );
        scrollToBottom(true);
      }

      try {
        await sendSteer({
          me,
          setStreams,
          lastSpaceIdRef,
          targetSpaceId,
          targetTaskId,
          text,
          mode,
          retryEntry,
          tempSteerId,
        });
      } catch (err) {
        if (lastSpaceIdRef.current === targetSpaceId) {
          dropFailedSteer(setStreams, targetTaskId, tempSteerId, hadStreamBefore);
        }
        if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
          clearRecentRoomTask(me, targetSpaceId, targetTaskId);
          if (lastSpaceIdRef.current === targetSpaceId) {
            setStreams((prev) =>
              reduceStreamEvent(prev, {
                type: "stream",
                kind: "clear",
                task_id: targetTaskId,
                space_id: targetSpaceId,
              }),
            );
            setTasks((prev) => prev.filter((t) => t.task_id !== targetTaskId));
            refreshTasks(targetSpaceId);
          }
          sendFallbackToTargetSpace();
          return;
        }
        const msg = (err as Error).message || "Could not steer run";
        const failedEntry: PendingRoomSend = retryEntry ?? {
          clientId: nextClientId("opt"),
          me,
          spaceId: targetSpaceId,
          kind: "steer",
          steerMode: mode,
          steerTaskId: targetTaskId,
          text,
          to: fallback.to,
          asAgent: true,
          role: fallback.role,
          files: [],
          stagedArtifacts: fallback.stagedArtifacts,
          existingArtifactIds: fallback.stagedArtifacts.map((a) => a.artifact_id),
          attachmentLabels: [],
          checkAnswer: fallback.checkAnswer,
          skillMatch: fallback.skillMatch,
          createdAt: new Date().toISOString(),
          preExistingIds: new Set(),
          status: "failed",
          error: msg,
        };
        failRoomPendingSend(failedEntry, msg);
      }
    },
    [jumpToLatest, me, refreshTasks, runOptimisticSend, scrollToBottom],
  );
  dispatchSteerRef.current = dispatchSteer;
  const handleSteer = async (
    text: string,
    mode: "steer" | "follow_up" = "steer",
    fallback: SteerFallbackPayload,
  ): Promise<boolean | "ended"> => {
    const targetTaskId = activeTaskId;
    const targetSpaceId = spaceId;
    if (!targetTaskId) return "ended";
    void dispatchSteer(targetSpaceId, targetTaskId, text, mode, fallback);
    return true;
  };
  return handleSteer;
}

type UseMessageActionsOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  onSelectSpace: (spaceId: string) => void;
  room: ReturnType<typeof useRoomState>;
  modelPref: ThreadModelPref;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  refreshSpaceData: (sid: string) => Promise<void>;
  pinnedByMessageId: Map<string, RoomMemory>;
  setSending: Dispatch<SetStateAction<boolean>>;
};

function useMessageActions({
  spaceId,
  onRefreshSpaces,
  onSelectSpace,
  room,
  modelPref,
  scrollToBottom,
  lastSpaceIdRef,
  refreshSpaceData,
  pinnedByMessageId,
  setSending,
}: UseMessageActionsOptions) {
  const { messages, memories, setMemories, tasks } = room;

  const handleRerun = async (m: Message) => {
    const originSpaceId =
      typeof m.body?.origin_space_id === "string" && m.body.origin_space_id
        ? m.body.origin_space_id
        : spaceId;
    let prompt =
      typeof m.body?.origin_prompt === "string" && m.body.origin_prompt.trim()
        ? m.body.origin_prompt.trim()
        : "";
    if (!prompt && m.task_id) {
      const taskMsg = messages.find((x) => x.kind === "task" && x.task_id === m.task_id);
      prompt = String(taskMsg?.body?.prompt ?? "").trim();
    }
    if (!prompt && m.task_id) {
      const taskSummary = tasks.find((t) => t.task_id === m.task_id);
      prompt = String(taskSummary?.prompt ?? "").trim();
    }
    if (!prompt) {
      toast.error("Could not find original prompt to regenerate");
      return;
    }
    const authorRole = (m.author || "").replace(/^agent:/, "");
    const role = ["lead", "analyst", "researcher", "reviewer"].includes(authorRole) ? authorRole : undefined;
    setSending(true);
    try {
      await api.startRun(originSpaceId, prompt, undefined, undefined, role, {
        model_id: modelPref.modelId,
        thinking_level: modelPref.thinkingLevel,
      });
      toast.success(originSpaceId !== spaceId ? "Re-run started in original room" : "Regenerating answer…");
      if (originSpaceId !== spaceId) {
        onSelectSpace(originSpaceId);
      } else {
        void refreshSpaceData(spaceId);
        scrollToBottom(true);
      }
      onRefreshSpaces();
    } catch (err) {
      toast.error((err as Error).message || "Could not regenerate run");
    } finally {
      setSending(false);
    }
  };
  const handleCancelTask = async (taskId: string) => {
    try {
      await api.cancelRun(taskId);
      toast.success("Stopping agent run…");
      void refreshSpaceData(spaceId);
    } catch (err) {
      toast.error((err as Error).message || "Could not stop run");
    }
  };
  const pinningIdsRef = useRef<Set<string>>(new Set());
  const handlePinMessage = async (m: Message) => {
    const existing = pinnedByMessageId.get(m.message_id);
    if (existing) {
      await handleUnpinMemory(existing.memory_id);
      return;
    }
    if (pinningIdsRef.current.has(m.message_id)) return;
    const text = String(m.body?.text ?? m.body?.prompt ?? "").trim();
    if (!text) return;
    const plainTitle = text
      .replace(/[#*_`>~[\]]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const targetSpaceId = spaceId;
    const ep = getCacheEpoch();
    pinningIdsRef.current.add(m.message_id);
    try {
      const created = await api.createMemory(targetSpaceId, {
        title: plainTitle.slice(0, 64) + (plainTitle.length > 64 ? "…" : ""),
        body: text,
        source_message_id: m.message_id,
        task_id: m.task_id ?? undefined,
      });
      if (lastSpaceIdRef.current !== targetSpaceId) return;
      setMemories((prev) => {
        const next = [created, ...prev.filter((x) => x.memory_id !== created.memory_id)];
        setCachedSpace(targetSpaceId, { memories: next }, ep);
        return next;
      });
      toast.success("Pinned message to context");
    } catch (err) {
      toast.error((err as Error).message || "Could not pin message");
    } finally {
      pinningIdsRef.current.delete(m.message_id);
    }
  };
  const handleUnpinMemory = async (memoryId: string) => {
    const targetSpaceId = spaceId;
    const ep = getCacheEpoch();
    const removedItem = memories.find((x) => x.memory_id === memoryId);
    setMemories((prev) => {
      const optimistic = prev.filter((x) => x.memory_id !== memoryId);
      setCachedSpace(targetSpaceId, { memories: optimistic }, ep);
      return optimistic;
    });
    try {
      await api.deleteMemory(targetSpaceId, memoryId);
      if (lastSpaceIdRef.current === targetSpaceId) {
        toast.success("Removed from pinned context");
      }
    } catch (err) {
      if (lastSpaceIdRef.current === targetSpaceId && removedItem) {
        setMemories((prev) => {
          if (prev.some((x) => x.memory_id === removedItem.memory_id)) return prev;
          const restored = [removedItem, ...prev];
          setCachedSpace(targetSpaceId, { memories: restored }, ep);
          return restored;
        });
      }
      toast.error((err as Error).message || "Could not remove pinned note");
    }
  };
  return { handleRerun, handleCancelTask, handlePinMessage, handleUnpinMemory };
}

type UseDivergeOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  onSelectSpace: (spaceId: string) => void;
  modelPref: ThreadModelPref;
  refreshSpaceData: (sid: string) => Promise<void>;
  panels: ReturnType<typeof usePanelState>;
};

function useDiverge({
  spaceId,
  onRefreshSpaces,
  onSelectSpace,
  modelPref,
  refreshSpaceData,
  panels,
}: UseDivergeOptions) {
  const {
    divergeMessage,
    setDivergeMessage,
    divergePrompt,
    setDivergePrompt,
    divergeName,
    setDivergeName,
    diverging,
    setDiverging,
  } = panels;

  const openDiverge = (m: Message) => {
    setDivergeMessage(m);
    setDivergePrompt("");
    setDivergeName("");
  };
  const submitDiverge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!divergeMessage || diverging) return;
    setDiverging(true);
    const openingQuestion = divergePrompt.trim();
    let created: Awaited<ReturnType<typeof api.forkSpace>>;
    try {
      created = await api.forkSpace(spaceId, {
        up_to_message_id: divergeMessage.message_id,
        name: divergeName.trim() || undefined,
      });
    } catch (err) {
      toast.error((err as Error).message || "Could not diverge from this message");
      setDiverging(false);
      return;
    }

    setDivergeMessage(null);
    setDivergePrompt("");
    setDivergeName("");
    onRefreshSpaces();
    onSelectSpace(created.space_id);

    if (openingQuestion) {
      try {
        await api.startRun(created.space_id, openingQuestion, undefined, undefined, undefined, {
          model_id: modelPref.modelId,
          thinking_level: modelPref.thinkingLevel,
        });
        toast.success(
          `Diverged into new personal session (${created.copied_messages} message${created.copied_messages === 1 ? "" : "s"} carried over)`,
        );
      } catch (err) {
        toast.warning(
          `Diverged into new session, but the opening question could not be sent: ${(err as Error).message || "try sending below"}`,
        );
      }
    } else {
      toast.success(
        `Diverged into new personal session (${created.copied_messages} message${created.copied_messages === 1 ? "" : "s"} carried over)`,
      );
    }
    setDiverging(false);
  };
  const [uploading, setUploading] = useState(false);
  const handleUploadFromAside = async (list: FileList) => {
    setUploading(true);
    try {
      for (const f of Array.from(list)) {
        await api.uploadFile(spaceId, f, { postMessage: true });
      }
      toast.success(`Uploaded ${list.length} file${list.length === 1 ? "" : "s"}`);
      void refreshSpaceData(spaceId);
    } catch (err) {
      toast.error((err as Error).message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };
  return { openDiverge, submitDiverge, uploading, handleUploadFromAside };
}

type UseRoomLifecycleOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  onLeftSpace: () => void;
  space: SpaceDetail | undefined;
  setSpace: Dispatch<SetStateAction<SpaceDetail | undefined>>;
  spaceFetchSeqRef: RefObject<number>;
  refreshSpaceData: (sid: string) => Promise<void>;
  setRenaming: Dispatch<SetStateAction<boolean>>;
};

function useRoomLifecycle({
  spaceId,
  onRefreshSpaces,
  onLeftSpace,
  space,
  setSpace,
  spaceFetchSeqRef,
  refreshSpaceData,
  setRenaming,
}: UseRoomLifecycleOptions) {
  const [closing, setClosing] = useState(false);
  const setClosed = async (what: typeof closingApi.close) => {
    setClosing(true);
    try {
      const state = await what(spaceId);
      setSpace((s) => (s?.space_id === spaceId ? { ...s, ...state } : s));
      void refreshSpaceData(spaceId);
      onRefreshSpaces();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setClosing(false);
    }
  };
  const closeRoom = async () => {
    if (
      await confirmDialog({
        title: `Close “${space!.name}”?`,
        body: "Everyone in it can still read it, but nobody can change it. Runs, workflows and schedules in it stop. You can reopen it later.",
        confirm: "Close room",
      })
    )
      await setClosed(closingApi.close);
  };
  const reopenRoom = () => setClosed(closingApi.reopen);
  const [exporting, setExporting] = useState(false);
  const exportRecord = async () => {
    setExporting(true);
    const making = closingApi.record(space!);
    toast.promise(making, {
      loading: "Making the record…",
      success: "The record is in your downloads",
      error: (err: Error) => err.message,
    });
    await making.catch(() => undefined);
    setExporting(false);
  };
  const handleLeaveSpace = async () => {
    if (!space) return;
    if (
      !(await confirmDialog({
        title: `Leave “${space.name}”?`,
        body: "You'll stop seeing its messages and files.",
        confirm: "Leave",
        danger: true,
      }))
    )
      return;
    try {
      await api.leave(space.space_id);
      toast.success(`Left ${space.name}`);
      onRefreshSpaces();
      onLeftSpace();
    } catch (err) {
      toast.error((err as Error).message || "Could not leave space");
    }
  };
  const [renameDraft, setRenameDraft] = useState("");
  const renameOriginRef = useRef("");
  const savePersonalRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!space || !trimmed || trimmed === space.name || trimmed === renameOriginRef.current.trim()) {
      setRenaming(false);
      return;
    }
    try {
      const spaceSeq = ++spaceFetchSeqRef.current;
      const updated = await api.updateSpace(space.space_id, { name: trimmed });
      if (spaceFetchSeqRef.current === spaceSeq) {
        setSpace((s) => (s ? { ...s, name: updated.name } : s));
      }
      setRenaming(false);
      onRefreshSpaces();
    } catch (err) {
      toast.error((err as Error).message || "Could not rename session");
    }
  };
  return {
    closing,
    closeRoom,
    reopenRoom,
    exporting,
    exportRecord,
    handleLeaveSpace,
    renameDraft,
    setRenameDraft,
    renameOriginRef,
    savePersonalRename,
  };
}

type UseProofActionsOptions = {
  messages: Message[];
  files: Artifact[];
  proofTarget: ProofTarget | null;
  setProofTarget: Dispatch<SetStateAction<ProofTarget | null>>;
  closeProof: () => void;
  openProof: (next: ProofTarget) => void;
};

function useProofActions({
  messages,
  files,
  proofTarget,
  setProofTarget,
  closeProof,
  openProof,
}: UseProofActionsOptions) {
  const proofActionsApi = useMemo(
    () => ({
      openProof,
      closeProof,
      selectProofClaim: (n: number | null) =>
        setProofTarget((prev) => (prev ? { ...prev, focusedClaim: n } : null)),
    }),
    [openProof, closeProof],
  );
  const liveProofTarget = useMemo<ProofTarget | null>(() => {
    if (!proofTarget) return null;
    const liveMsg =
      messages.find((m) => m.message_id === proofTarget.message.message_id) ?? proofTarget.message;
    const liveText = String(liveMsg.body?.text ?? "");
    const liveSources = Array.isArray(liveMsg.body?.sources) ? liveMsg.body.sources : [];
    const liveCitations = indexCitations(liveText, liveSources, files);
    const liveOutdated = computeOutdatedSources(liveCitations, files, liveMsg.created_at);
    return {
      ...proofTarget,
      message: liveMsg,
      citations: liveCitations,
      outdatedFiles: liveOutdated,
    };
  }, [proofTarget, messages, files]);
  return { proofActionsApi, liveProofTarget };
}

type SpaceHeadLeadProps = {
  roomUnread: RoomUnread | undefined;
  hasUnreadOtherRooms: boolean;
  onOpenMobileNav: (() => void) | undefined;
  space: SpaceDetail | undefined;
  loadingSpace: boolean;
  renaming: boolean;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  roomLifecycle: ReturnType<typeof useRoomLifecycle>;
  kindIcon: JSX.Element;
};

function SpaceHeadLead({
  roomUnread,
  hasUnreadOtherRooms,
  onOpenMobileNav,
  space,
  loadingSpace,
  renaming,
  setRenaming,
  roomLifecycle,
  kindIcon,
}: SpaceHeadLeadProps) {
  const { renameDraft, setRenameDraft, savePersonalRename } = roomLifecycle;

  return (
    <div className="space-head-lead">
      {onOpenMobileNav && (
        <Button
          size="icon"
          variant="ghost"
          className="mobile-menu-btn hidden max-[960px]:inline-flex"
          aria-label="Open navigation"
          onClick={onOpenMobileNav}
        >
          <MenuIcon size={17} />
          {hasUnreadOtherRooms && (
            <>
              <span className="mobile-menu-dot" aria-hidden="true" />
              <span className="sr-only">Unread chats</span>
            </>
          )}
        </Button>
      )}
      {space?.kind !== "personal" && <span className="space-kind-ico">{kindIcon}</span>}
      {renaming && space ? (
        <form
          onSubmit={(e) => void savePersonalRename(e)}
          style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}
        >
          <input
            autoFocus
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => setRenaming(false)}
            style={{
              flex: 1,
              minWidth: 0,
              width: "100%",
              height: 28,
              borderRadius: 6,
              border: "1px solid var(--ring)",
              background: "var(--card)",
              color: "var(--text)",
              padding: "0 8px",
              fontSize: 14,
              fontWeight: 600,
            }}
          />
          <Button
            type="submit"
            size="sm"
            variant="accent"
            aria-label="Save name"
            onMouseDown={(e) => e.preventDefault()}
          >
            <Check size={12} />
          </Button>
        </form>
      ) : (
        <h1 className="space-title truncate" title={space?.name}>
          {space?.name ?? (loadingSpace ? "Loading…" : "Space")}
        </h1>
      )}

      {space?.label_mode === "strict" && (
        <span
          className="space-restricted-badge"
          title="Information here may only flow to people cleared for all of it"
        >
          <Badge variant="outline" className="max-[640px]:px-1.5 max-[640px]:py-0.5">
            <ShieldCheck size={11} className="hidden max-[640px]:inline" aria-hidden="true" />
            <span className="max-[640px]:hidden">Restricted</span>
            <span className="sr-only min-[641px]:hidden">Restricted</span>
          </Badge>
        </span>
      )}
      {roomUnread?.muted && <BellOff size={13} className="space-muted" aria-label="Muted" />}
    </div>
  );
}

type MobileInboxButtonProps = {
  notificationCount: number;
  unreadCap: number;
  onOpenNotifications: () => void;
};

function MobileInboxButton({ notificationCount, unreadCap, onOpenNotifications }: MobileInboxButtonProps) {
  return (
    <Button
      size="icon"
      variant="ghost"
      className="mobile-head-bell hidden max-[960px]:inline-flex"
      aria-label="Open notifications"
      onClick={onOpenNotifications}
    >
      <Bell size={15} />
      {notificationCount > 0 && (
        <span className="ri-badge mention mobile-bell-badge">
          {formatBadgeCount(notificationCount, unreadCap)}
        </span>
      )}
    </Button>
  );
}

type RoomOptionsMenuProps = {
  roomUnread: RoomUnread | undefined;
  onMarkRoomUnread: ((spaceId: string, messageId?: string) => void) | undefined;
  onToggleRoomMute: ((spaceId: string, muted: boolean) => void) | undefined;
  space: SpaceDetail;
  manualUnreadRef: RefObject<boolean>;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  closed: boolean;
  roomLifecycle: ReturnType<typeof useRoomLifecycle>;
};

function RoomOptionsMenu({
  roomUnread,
  onMarkRoomUnread,
  onToggleRoomMute,
  space,
  manualUnreadRef,
  setRenaming,
  closed,
  roomLifecycle,
}: RoomOptionsMenuProps) {
  const { closeRoom, exporting, exportRecord, handleLeaveSpace, setRenameDraft, renameOriginRef } =
    roomLifecycle;

  return (
    <Menu label="Room options" align="end" triggerClassName="head-icon-btn">
      {onToggleRoomMute && (
        <MenuItem
          icon={roomUnread?.muted ? <Bell size={14} /> : <BellOff size={14} />}
          title="Mentions still reach you while a room is muted"
          onClick={() => onToggleRoomMute(space.space_id, !roomUnread?.muted)}
        >
          {roomUnread?.muted ? "Unmute room" : "Mute room"}
        </MenuItem>
      )}
      {onMarkRoomUnread && (
        <MenuItem
          icon={<Mail size={14} />}
          onClick={() => {
            manualUnreadRef.current = true;
            onMarkRoomUnread(space.space_id);
          }}
        >
          Mark as unread
        </MenuItem>
      )}
      {space.kind === "personal" && (
        <MenuItem
          icon={<Pencil size={14} />}
          onClick={() => {
            renameOriginRef.current = space.name;
            setRenameDraft(space.name);
            setRenaming(true);
          }}
        >
          Rename
        </MenuItem>
      )}
      <MenuItem icon={<Download size={14} />} disabled={exporting} onClick={() => void exportRecord()}>
        Export record
      </MenuItem>
      {space.can_close && !closed && (
        <MenuItem icon={<Lock size={14} />} onClick={() => void closeRoom()}>
          Close room
        </MenuItem>
      )}
      {space.kind !== "personal" && (
        <MenuItem icon={<LogOut size={14} />} onClick={() => void handleLeaveSpace()}>
          Leave
        </MenuItem>
      )}
    </Menu>
  );
}

type AsideToggleButtonProps = {
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null;
  panels: ReturnType<typeof usePanelState>;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  roomFocus: ReturnType<typeof useRoomFocus>;
  closeArtifact: () => void;
  hasCustomRightDrawer: boolean;
};

function AsideToggleButton({
  activeArtifact,
  panels,
  setShareMessage,
  roomFocus,
  closeArtifact,
  hasCustomRightDrawer,
}: AsideToggleButtonProps) {
  const { asideOpen, setAsideOpen, setMobileAsideOpen } = roomFocus;

  const { setCitationTarget, setProofTarget, setThreadRoot, artifactDrawerRef } = panels;

  return (
    <Button
      size="icon"
      className="aside-toggle-btn"
      variant={asideOpen && !hasCustomRightDrawer ? "secondary" : "ghost"}
      title={asideOpen && !hasCustomRightDrawer ? "Hide details" : "Show details"}
      aria-label="Toggle room details"
      onClick={() => {
        if (window.innerWidth <= 960) {
          setMobileAsideOpen((o) => !o);
        } else if (hasCustomRightDrawer) {
          const showAside = () => {
            closeArtifact();
            setProofTarget(null);
            setCitationTarget(null);
            setShareMessage(null);
            setThreadRoot(null);
            setAsideOpen(true);
          };
          if (activeArtifact && artifactDrawerRef.current) artifactDrawerRef.current.ifDiscardable(showAside);
          else showAside();
        } else {
          setAsideOpen((o) => !o);
        }
      }}
    >
      <PanelRight size={15} />
    </Button>
  );
}

type EmptyRoomLaunchpadProps = {
  space: SpaceDetail;
  composerRef: RefObject<SpaceComposerHandle | null>;
  starters: { title: string; subtitle: string; role: AgentRole; prompt: string }[];
  enabledSkills: Skill[];
};

function EmptyRoomLaunchpad({ space, composerRef, starters, enabledSkills }: EmptyRoomLaunchpadProps) {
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

type PagingErrorNoticeProps = {
  olderCursorRef: RefObject<string | null>;
  newerCursorRef: RefObject<string | null>;
  pagingError: string;
  roomLoading: ReturnType<typeof useRoomLoading>;
};

function PagingErrorNotice({
  olderCursorRef,
  newerCursorRef,
  pagingError,
  roomLoading,
}: PagingErrorNoticeProps) {
  const { loadOlder, loadNewer, jumpToLatest } = roomLoading;

  return (
    <div
      className="alert-box"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        padding: "8px 12px",
        fontSize: 12.5,
      }}
    >
      <span>{pagingError}</span>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          if (olderCursorRef.current) void loadOlder();
          else if (newerCursorRef.current) void loadNewer();
          else void jumpToLatest();
        }}
      >
        Retry
      </Button>
    </div>
  );
}

type PendingMessageRowProps = {
  me: string;
  streams: Record<string, StreamDraft>;
  composerRef: RefObject<SpaceComposerHandle | null>;
  runOptimisticSend: (entry: PendingRoomSend) => Promise<void>;
  stablePeople: Person[];
  opt: PendingRoomSend;
};

function PendingMessageRow({
  me,
  streams,
  composerRef,
  runOptimisticSend,
  stablePeople,
  opt,
}: PendingMessageRowProps) {
  return (
    <OptimisticMessageRow
      me={me}
      displayName={nameOf(stablePeople, me)}
      text={opt.text}
      attachments={opt.attachmentLabels}
      createdAt={opt.createdAt}
      asAgent={opt.asAgent}
      status={opt.status === "sent" ? "sending" : opt.status}
      showStartingIndicator={!opt.resolvedTaskId || !streams[opt.resolvedTaskId]}
      error={opt.error}
      onRetry={() => void runOptimisticSend(opt)}
      onEdit={
        opt.text || opt.files.length > 0 || opt.stagedArtifacts.length > 0
          ? () => {
              removeRoomPendingSend(opt.me, opt.spaceId, opt.clientId);
              composerRef.current?.restoreDraft({
                text: opt.text,
                files: opt.files,
                artifacts: opt.stagedArtifacts,
                to: opt.to,
                role: opt.role,
                checkAnswer: opt.checkAnswer,
              });
            }
          : undefined
      }
      onDismiss={() => removeRoomPendingSend(opt.me, opt.spaceId, opt.clientId)}
    />
  );
}

type FeedJumpBarProps = {
  newerCursor: string | null;
  scrollToBottom: (force?: boolean) => void;
  pendingLiveCount: number;
  jumpToLatest: () => Promise<void>;
  mainStreams: StreamDraft[];
};

function FeedJumpBar({
  newerCursor,
  scrollToBottom,
  pendingLiveCount,
  jumpToLatest,
  mainStreams,
}: FeedJumpBarProps) {
  return (
    <div className="feed-jump-bar">
      <button
        type="button"
        className="feed-jump-btn"
        data-testid="conclave-jump-latest"
        onClick={() => (newerCursor !== null ? void jumpToLatest() : scrollToBottom(true))}
      >
        <ArrowDown size={14} />
        <span>
          {mainStreams.length > 0
            ? "Agent is replying · Jump to latest"
            : pendingLiveCount > 0
              ? `New messages · Jump to latest`
              : "Jump to latest"}
        </span>
      </button>
    </div>
  );
}

type RoomCitationDrawerProps = {
  citationTarget: CitationTarget;
  panels: ReturnType<typeof usePanelState>;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  closeCitation: () => void;
};

function RoomCitationDrawer({
  citationTarget,
  panels,
  openArtifact,
  closeCitation,
}: RoomCitationDrawerProps) {
  const { setCitationTarget, setLineageReq, returnThreadRef } = panels;

  return (
    <CitationDrawer
      target={citationTarget}
      onClose={closeCitation}
      onOpenArtifact={(id, opts) =>
        openArtifact(id, opts?.page, opts?.highlight, opts?.ord, {
          anchor: opts?.anchor,
          fromThread: returnThreadRef.current,
        })
      }
      onOpenLineage={(mid) => {
        returnThreadRef.current = null;
        setCitationTarget(null);
        setLineageReq({ messageId: mid });
      }}
    />
  );
}

type DivergeDialogProps = {
  space: SpaceDetail | undefined;
  divergeMessage: Message;
  panels: ReturnType<typeof usePanelState>;
  submitDiverge: (e: React.FormEvent) => Promise<void>;
};

function DivergeDialog({ space, divergeMessage, panels, submitDiverge }: DivergeDialogProps) {
  const { setDivergeMessage, divergePrompt, setDivergePrompt, divergeName, setDivergeName, diverging } =
    panels;

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Diverge into a new personal session"
      onClick={() => !diverging && setDivergeMessage(null)}
    >
      <div className="dialog" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <GitBranch size={15} className="text-blue-500" />
            <strong>Diverge from here</strong>
          </div>
          <Button
            size="icon"
            variant="ghost"
            disabled={diverging}
            aria-label="Close diverge dialog"
            onClick={() => setDivergeMessage(null)}
          >
            <X size={14} />
          </Button>
        </div>
        <p className="lbl" style={{ marginBottom: 10 }}>
          Creates a new personal session with conversation history, pinned notes, and files up to this
          message. Later turns are excluded.
        </p>
        <div
          className="aside-card"
          style={{
            marginBottom: 12,
            fontSize: 12.5,
            color: "var(--soft)",
            maxHeight: 92,
            overflow: "hidden",
            overflowWrap: "anywhere",
          }}
        >
          {String(divergeMessage.body?.text ?? divergeMessage.body?.prompt ?? "")
            .trim()
            .slice(0, 220)}
          {String(divergeMessage.body?.text ?? divergeMessage.body?.prompt ?? "").trim().length > 220
            ? "…"
            : ""}
        </div>
        <form
          onSubmit={(e) => void submitDiverge(e)}
          style={{ display: "flex", flexDirection: "column", gap: 10 }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="lbl">Ask in the new personal session (optional)</span>
            <textarea
              autoFocus
              rows={3}
              value={divergePrompt}
              onChange={(e) => setDivergePrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submitDiverge(e);
                }
              }}
              placeholder="Type a new question to immediately ask the agent in the diverged session, or leave blank to just fork…"
              aria-label="Divergent opening question"
              style={{
                borderRadius: 8,
                border: "1px solid var(--input)",
                background: "var(--card)",
                color: "var(--text)",
                padding: "8px 10px",
                fontSize: 13,
                fontFamily: "inherit",
                resize: "vertical",
              }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="lbl">Session name (optional)</span>
            <input
              type="text"
              value={divergeName}
              onChange={(e) => setDivergeName(e.target.value)}
              placeholder={`Diverged · ${space?.name ?? "Session"}`}
              aria-label="Diverged session name"
              style={{
                height: 32,
                borderRadius: 7,
                border: "1px solid var(--input)",
                background: "var(--card)",
                color: "var(--text)",
                padding: "0 10px",
                fontSize: 13,
              }}
            />
          </label>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={diverging}
              onClick={() => setDivergeMessage(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="accent" disabled={diverging}>
              <GitBranch size={13} />
              {diverging ? "Diverging…" : divergePrompt.trim() ? "Diverge & ask" : "Diverge session"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

type RoomDiffDrawerProps = {
  diffReq: DiffRequest;
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  openCitation: (target: CitationTarget, opts?: { fromThread?: Message | null }) => void;
};

function RoomDiffDrawer({ diffReq, setDiffReq, openArtifact, openCitation }: RoomDiffDrawerProps) {
  return (
    <DiffDrawer
      request={diffReq}
      onClose={() => setDiffReq(null)}
      onOpenFile={({ artifactId, page }) => {
        setDiffReq(null);
        openArtifact(artifactId, page);
      }}
      onInspectCitation={(t) => {
        setDiffReq(null);
        openCitation({
          source: t.source,
          messageId: t.messageId,
          taskId: t.taskId,
        });
      }}
    />
  );
}

type UseInitialLoadOptions = {
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  flashHighlight: (messageId: string) => void;
  feedListRef: RefObject<MessageFeedHandle | null>;
  loading: ReturnType<typeof useLoadingState>;
  loadSecondaryData: (sid: string, ep: number, opts?: { skipTasks?: boolean }) => void;
  setActiveArtifact: Dispatch<
    SetStateAction<{
      id: string;
      page?: number | null;
      ord?: number | null;
      highlight?: string | null;
      anchor?: ReviewAnchor | null;
      jump?: number;
      commentId?: string | null;
      reviewId?: string | null;
    } | null>
  >;
  panels: ReturnType<typeof usePanelState>;
};

function useInitialLoad({
  callbacksRef,
  room,
  paging,
  flashHighlight,
  feedListRef,
  loading,
  loadSecondaryData,
  setActiveArtifact,
  panels,
}: UseInitialLoadOptions) {
  const { setMessages, setTasks, setSpace, setFreshTasksOf } = room;
  const { setOlderCursor, setNewerCursor, pageSeqRef, setLoadingPage, setPagingError, setPendingLiveCount } =
    paging;
  const { lastSpaceIdRef, setLoadingSpace, setLoadError, spaceFetchSeqRef } = loading;
  const { setThreadRoot, setFocusNotice, setFocusThreadReplyId, setCitationTarget, setProofTarget } = panels;

  const [shareMessage, setShareMessage] = useState<Message | null>(null);
  const loadSpaceInitial = useCallback(
    async (sid: string, aroundId?: string | null) => {
      const ep = getCacheEpoch();
      const seq = ++pageSeqRef.current;
      const spaceSeq = ++spaceFetchSeqRef.current;
      setLoadingPage(true);
      setPagingError(null);
      setFocusNotice(null);
      const tasksPromise = api.spaceTasks(sid).then(
        (t) => {
          if (lastSpaceIdRef.current === sid) {
            setTasks(t);
            setFreshTasksOf(sid);
            setCachedSpace(sid, { tasks: t }, ep);
          }
          return t;
        },
        () => null,
      );
      try {
        const spPromise = api.space(sid);
        if (aroundId) {
          const [sp, aroundRes] = await Promise.all([
            spPromise,
            searchApi
              .messagesPage(sid, { around: aroundId, limit: 60 })
              .then((page) => ({ ok: true as const, page }))
              .catch((err) => ({ ok: false as const, err })),
          ]);
          if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
          if (spaceFetchSeqRef.current === spaceSeq) {
            setSpace(sp);
            setCachedSpace(sid, { space: sp }, ep);
          }
          setLoadingSpace(false);
          setLoadError(undefined);
          if (aroundRes.ok) {
            const page = aroundRes.page;
            setMessages(page.messages);
            setOlderCursor(page.older);
            setNewerCursor(page.newer);
            setPendingLiveCount(0);
            setLoadingPage(false);
            const feedTarget = page.thread_root_id ?? page.focus_id ?? aroundId;
            flashHighlight(feedTarget);
            feedListRef.current?.scrollToMessage(feedTarget);
            const wantThread = Boolean(new URLSearchParams(window.location.search).get("thread"));
            if (page.thread_root_id) {
              const rootMsg = page.messages.find((m) => m.message_id === page.thread_root_id);
              if (rootMsg) {
                setActiveArtifact(null);
                setCitationTarget(null);
                setProofTarget(null);
                setShareMessage(null);
                setThreadRoot(rootMsg);
                setFocusThreadReplyId(page.focus_id ?? aroundId);
              }
            } else if (wantThread) {
              const rootMsg = page.messages.find((m) => m.message_id === feedTarget);
              if (rootMsg) {
                setActiveArtifact(null);
                setCitationTarget(null);
                setProofTarget(null);
                setShareMessage(null);
                setThreadRoot(rootMsg);
                setFocusThreadReplyId(null);
              }
            }
            loadSecondaryData(sid, ep, { skipTasks: true });
            return;
          }
          const aroundErr: any = aroundRes.err;
          if (aroundErr?.status === 401) {
            callbacksRef.current.onAuthExpired();
            return;
          }
          if (aroundErr?.status === 404) {
            setFocusNotice("That message is not available.");
          } else {
            setPagingError((aroundErr as Error).message || "Could not jump to that message.");
          }
          const latest = await searchApi.messagesPage(sid, { limit: 60 });
          if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
          setMessages(latest.messages);
          setOlderCursor(latest.older);
          setNewerCursor(null);
          setPendingLiveCount(0);
          setLoadingPage(false);
          setCachedSpace(sid, { messages: latest.messages, olderCursor: latest.older }, ep);
          feedListRef.current?.scrollToBottom(true);
          loadSecondaryData(sid, ep, { skipTasks: true });
          return;
        }

        const [sp, latest] = await Promise.all([spPromise, searchApi.messagesPage(sid, { limit: 60 })]);
        void tasksPromise;
        if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
        if (spaceFetchSeqRef.current === spaceSeq) {
          setSpace(sp);
          setCachedSpace(sid, { space: sp }, ep);
        }
        setLoadingSpace(false);
        setLoadError(undefined);
        setMessages(latest.messages);
        setOlderCursor(latest.older);
        setNewerCursor(null);
        setPendingLiveCount(0);
        setLoadingPage(false);
        setCachedSpace(sid, { messages: latest.messages, olderCursor: latest.older }, ep);
        feedListRef.current?.scrollToBottom(true);
        loadSecondaryData(sid, ep, { skipTasks: true });
      } catch (err: any) {
        if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
        setLoadingSpace(false);
        setLoadingPage(false);
        if (err?.status === 401) {
          callbacksRef.current.onAuthExpired();
          return;
        }
        if (err?.status === 404 || err?.status === 403) {
          setLoadError("This space is not available.");
          callbacksRef.current.onSpaceMissing?.();
          return;
        }
        setLoadError((err as Error).message || "Could not load space.");
      }
    },
    [flashHighlight, loadSecondaryData],
  );
  return { shareMessage, setShareMessage, loadSpaceInitial };
}

type UseRoomFocusOptions = {
  spaceId: string;
  focusMessageId: string | undefined;
  focusNoteId: string | undefined;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  messagesRef: RefObject<Message[]>;
  paging: ReturnType<typeof usePagingState>;
  flashHighlight: (messageId: string) => void;
  feedListRef: RefObject<MessageFeedHandle | null>;
  lastSpaceIdRef: RefObject<string>;
  setActiveArtifact: Dispatch<
    SetStateAction<{
      id: string;
      page?: number | null;
      ord?: number | null;
      highlight?: string | null;
      anchor?: ReviewAnchor | null;
      jump?: number;
      commentId?: string | null;
      reviewId?: string | null;
    } | null>
  >;
  panels: ReturnType<typeof usePanelState>;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  handledFocusRef: RefObject<string | null>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
};

function useRoomFocus({
  spaceId,
  focusMessageId,
  focusNoteId,
  callbacksRef,
  setMessages,
  messagesRef,
  paging,
  flashHighlight,
  feedListRef,
  lastSpaceIdRef,
  setActiveArtifact,
  panels,
  setShareMessage,
  handledFocusRef,
  markThreadSeen,
}: UseRoomFocusOptions) {
  const { setOlderCursor, setNewerCursor, pageSeqRef, setLoadingPage, setPagingError, setPendingLiveCount } =
    paging;
  const { setThreadRoot, setFocusNotice, setFocusThreadReplyId, setCitationTarget, setProofTarget } = panels;

  useEffect(() => {
    if (!focusMessageId) {
      handledFocusRef.current = null;
      return;
    }
    if (handledFocusRef.current === focusMessageId) return;
    handledFocusRef.current = focusMessageId;
    if (messagesRef.current.some((m) => m.message_id === focusMessageId)) {
      setFocusNotice(null);
      flashHighlight(focusMessageId);
      feedListRef.current?.scrollToMessage(focusMessageId);
      const wantThread = Boolean(new URLSearchParams(window.location.search).get("thread"));
      if (wantThread) {
        const targetMsg = messagesRef.current.find((m) => m.message_id === focusMessageId);
        if (targetMsg) {
          setActiveArtifact(null);
          setCitationTarget(null);
          setProofTarget(null);
          setShareMessage(null);
          setThreadRoot(targetMsg);
          setFocusThreadReplyId(null);
          markThreadSeen(targetMsg.message_id, targetMsg.last_reply_at);
        }
      }
      return;
    }
    const sid = spaceId;
    const seq = ++pageSeqRef.current;
    setLoadingPage(true);
    setFocusNotice(null);
    setPagingError(null);
    void searchApi
      .messagesPage(sid, { around: focusMessageId, limit: 60 })
      .then((page) => {
        if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
        setMessages(page.messages);
        setOlderCursor(page.older);
        setNewerCursor(page.newer);
        setPendingLiveCount(0);
        setLoadingPage(false);
        const feedTarget = page.thread_root_id ?? page.focus_id ?? focusMessageId;
        flashHighlight(feedTarget);
        feedListRef.current?.scrollToMessage(feedTarget);
        const wantThread = Boolean(new URLSearchParams(window.location.search).get("thread"));
        if (page.thread_root_id) {
          const rootMsg = page.messages.find((m) => m.message_id === page.thread_root_id);
          if (rootMsg) {
            setActiveArtifact(null);
            setCitationTarget(null);
            setProofTarget(null);
            setShareMessage(null);
            setThreadRoot(rootMsg);
            setFocusThreadReplyId(page.focus_id ?? focusMessageId);
            markThreadSeen(rootMsg.message_id, rootMsg.last_reply_at);
          }
        } else if (wantThread) {
          const rootMsg = page.messages.find((m) => m.message_id === feedTarget);
          if (rootMsg) {
            setActiveArtifact(null);
            setCitationTarget(null);
            setProofTarget(null);
            setShareMessage(null);
            setThreadRoot(rootMsg);
            setFocusThreadReplyId(null);
            markThreadSeen(rootMsg.message_id, rootMsg.last_reply_at);
          }
        }
      })
      .catch((err: any) => {
        if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
        setLoadingPage(false);
        if (err?.status === 401) callbacksRef.current.onAuthExpired();
        else if (err?.status === 404) setFocusNotice("That message is not available.");
        else setPagingError((err as Error).message || "Could not jump to that message.");
      });
  }, [spaceId, focusMessageId, flashHighlight]);
  const [mobileAsideOpen, setMobileAsideOpen] = useState(false);
  const [asideOpen, setAsideOpen] = useState(true);
  useEffect(() => {
    if (!focusNoteId) return;
    setActiveArtifact(null);
    setCitationTarget(null);
    setProofTarget(null);
    setShareMessage(null);
    setThreadRoot(null);
    setAsideOpen(true);
    if (window.innerWidth <= 960) setMobileAsideOpen(true);
  }, [spaceId, focusNoteId]);
  return { mobileAsideOpen, setMobileAsideOpen, asideOpen, setAsideOpen };
}

type UseOptimisticSendOptions = {
  onRefreshSpaces: () => void;
  canModelPicker: boolean;
  canSandboxPython: boolean;
  canVerification: boolean;
  room: ReturnType<typeof useRoomState>;
  newerCursorRef: RefObject<string | null>;
  modelPref: ThreadModelPref;
  liveRef: RefObject<LiveHandle | null>;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  refreshSpaceData: (sid: string) => Promise<void>;
  scheduleSendFallbackRefresh: (sid: string, taskId: string) => void;
  jumpToLatest: () => Promise<void>;
};

function useOptimisticSend({
  onRefreshSpaces,
  canModelPicker,
  canSandboxPython,
  canVerification,
  room,
  newerCursorRef,
  modelPref,
  liveRef,
  scrollToBottom,
  lastSpaceIdRef,
  refreshSpaceData,
  scheduleSendFallbackRefresh,
  jumpToLatest,
}: UseOptimisticSendOptions) {
  const { setMessages, setStreams, tasksRef } = room;

  const dispatchSteerRef = useRef<
    (
      targetSpaceId: string,
      targetTaskId: string | undefined,
      text: string,
      mode: "steer" | "follow_up",
      fallback: SteerFallbackPayload,
      retryEntry?: PendingRoomSend,
    ) => Promise<void>
  >(async () => {});
  const runOptimisticSend = useCallback(
    (entry: PendingRoomSend): Promise<void> => {
      const targetSpaceId = entry.spaceId;
      updateRoomPendingSend(entry.me, targetSpaceId, entry.clientId, {
        status: entry.files.length > 0 ? "uploading" : "sending",
        error: undefined,
      });

      return enqueueRoomOp(entry.me, targetSpaceId, async () => {
        if (entry.kind === "steer") {
          await resendQueuedSteer(dispatchSteerRef, entry, targetSpaceId);
          return;
        }

        try {
          if (entry.skillMatch) {
            await api.runSkill(entry.skillMatch.skill.skill_id, {
              space_id: targetSpaceId,
              values: {},
              extra_note: entry.skillMatch.extraNote || undefined,
              artifact_ids: entry.existingArtifactIds.length ? entry.existingArtifactIds : undefined,
              model_id: canModelPicker ? modelPref.modelId : undefined,
              thinking_level: canModelPicker ? modelPref.thinkingLevel : undefined,
            });
            removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
            if (lastSpaceIdRef.current === targetSpaceId) {
              if (newerCursorRef.current !== null) {
                await jumpToLatest();
              } else {
                void refreshSpaceData(targetSpaceId);
                scrollToBottom(true);
              }
            }
            onRefreshSpaces();
            return;
          }

          const deliverQueuedSendResult = await deliverQueuedSend({
            setStreams,
            tasksRef,
            scrollToBottom,
            lastSpaceIdRef,
            entry,
            targetSpaceId,
          });
          if (!deliverQueuedSendResult) return;
          const { allArtifactIds } = deliverQueuedSendResult;

          const wsLive = Boolean(liveRef.current?.isConnected?.());
          if (entry.text) {
            const res = await reviewApi.sendMessage(targetSpaceId, {
              text: entry.text,
              to: entry.to,
              role: entry.role === "analyst" && !canSandboxPython ? "lead" : entry.role,
              artifact_ids: allArtifactIds.length ? allArtifactIds : undefined,
              model_id: canModelPicker ? modelPref.modelId : undefined,
              thinking_level: canModelPicker ? modelPref.thinkingLevel : undefined,
              check_answer: canVerification ? entry.checkAnswer : undefined,
            });
            if (res.to === "people" && res.message) {
              const created = res.message;
              updateRoomPendingSend(entry.me, targetSpaceId, entry.clientId, {
                status: "sent",
                resolvedMessageId: created.message_id,
                files: [],
                stagedArtifacts: [],
              });
              if (lastSpaceIdRef.current === targetSpaceId && newerCursorRef.current === null) {
                setMessages((prev) => mergeIncrementalMessages(prev, [created]));
                scrollToBottom(true);
              }
              removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
              if (!wsLive) onRefreshSpaces();
            } else if (res.to === "agent" && res.run?.task_id) {
              const taskId = res.run.task_id;
              recordRecentRoomTask(entry.me, targetSpaceId, taskId);
              if (lastSpaceIdRef.current === targetSpaceId) {
                updateRoomPendingSend(entry.me, targetSpaceId, entry.clientId, {
                  status: "sent",
                  resolvedTaskId: taskId,
                  files: [],
                  stagedArtifacts: [],
                });
                if (newerCursorRef.current !== null) {
                  await jumpToLatest();
                } else if (wsLive) {
                  scheduleSendFallbackRefresh(targetSpaceId, taskId);
                  scrollToBottom(true);
                } else {
                  void refreshSpaceData(targetSpaceId);
                  scrollToBottom(true);
                }
              } else {
                removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
              }
              if (!wsLive) onRefreshSpaces();
            } else {
              removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
              if (lastSpaceIdRef.current === targetSpaceId) {
                void refreshSpaceData(targetSpaceId);
              }
              onRefreshSpaces();
            }
          } else {
            if (lastSpaceIdRef.current === targetSpaceId) {
              if (newerCursorRef.current !== null) {
                await jumpToLatest();
              } else {
                await refreshSpaceData(targetSpaceId);
                scrollToBottom(true);
              }
            }
            removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
            onRefreshSpaces();
          }

          for (const f of entry.files) sentFilesCache.delete(f);
        } catch (err) {
          const msg = (err as Error).message || "Could not send message";
          failRoomPendingSend(entry, msg);
        }
      });
    },
    [
      canSandboxPython,
      canModelPicker,
      canVerification,
      jumpToLatest,
      modelPref.modelId,
      modelPref.thinkingLevel,
      onRefreshSpaces,
      refreshSpaceData,
      scheduleSendFallbackRefresh,
      scrollToBottom,
    ],
  );
  return { dispatchSteerRef, runOptimisticSend };
}

type RoomComposerProps = {
  spaceId: string;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  room: ReturnType<typeof useRoomState>;
  modelPreference: ReturnType<typeof useModelPreference>;
  lastSpaceIdRef: RefObject<string>;
  roomActions: ReturnType<typeof useRoomActions>;
};

function RoomComposer({
  spaceId,
  me,
  modelsCatalog,
  room,
  modelPreference,
  lastSpaceIdRef,
  roomActions,
}: RoomComposerProps) {
  const { activeTaskId, roomMessaging, uploading } = roomActions;

  const { handleSend, sending, handleRunSkill, handleSteer, handleCancelTask } = roomMessaging;

  const { modelPref, handleModelPrefChange, composerRef, liveRef } = modelPreference;

  const { files, setFiles, space, skills } = room;

  return (
    <SpaceComposer
      ref={composerRef}
      me={me}
      roomId={spaceId}
      space={space}
      skills={skills}
      files={files}
      activeTaskId={activeTaskId}
      sending={sending}
      uploading={uploading}
      modelsCatalog={modelsCatalog}
      modelPref={modelPref}
      onModelPrefChange={handleModelPrefChange}
      onTypingChange={(t) => liveRef.current?.sendTyping(t)}
      onSend={handleSend}
      onSteer={handleSteer}
      onCancelActive={activeTaskId ? () => void handleCancelTask(activeTaskId) : undefined}
      onFilesBrought={() => {
        const sid = spaceId;
        void api.artifacts(sid).then((arts) => {
          if (lastSpaceIdRef.current === sid) setFiles(arts);
        });
      }}
      onRunSkill={handleRunSkill}
    />
  );
}

function useRoomState(initialCache: SpaceCacheEntry | undefined) {
  const [messages, setMessages] = useState<Message[]>(initialCache?.messages ?? []);
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  const [files, setFiles] = useState<Artifact[]>(initialCache?.files ?? []);
  const filesRef = useRef<Artifact[]>(files);
  filesRef.current = files;
  const [memories, setMemories] = useState<RoomMemory[]>(initialCache?.memories ?? []);
  const memoriesRef = useRef<RoomMemory[]>(memories);
  memoriesRef.current = memories;
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const approvalsRef = useRef<Approval[]>(approvals);
  approvalsRef.current = approvals;
  const [streams, setStreams] = useState<Record<string, StreamDraft>>({});
  const streamsRef = useRef<Record<string, StreamDraft>>(streams);
  streamsRef.current = streams;
  const [tasks, setTasks] = useState<SpaceTaskSummary[]>(initialCache?.tasks ?? []);
  const tasksRef = useRef<SpaceTaskSummary[]>(tasks);
  tasksRef.current = tasks;
  const [space, setSpace] = useState<SpaceDetail | undefined>(initialCache?.space);
  const spaceEpochRef = useRef<number | null>(null);
  const [freshTasksOf, setFreshTasksOf] = useState<string>();
  const [memoriesLoaded, setMemoriesLoaded] = useState(Boolean(initialCache?.memories));
  const [bindings, setBindings] = useState<ChannelBinding[]>(initialCache?.bindings ?? []);
  const [skills, setSkills] = useState<Skill[]>(initialCache?.skills ?? []);
  const [presence, setPresence] = useState<PresenceViewer[]>(initialCache?.presence ?? []);
  const [typing, setTyping] = useState<PresenceViewer[]>([]);
  return {
    messages,
    setMessages,
    messagesRef,
    files,
    setFiles,
    filesRef,
    memories,
    setMemories,
    memoriesRef,
    approvals,
    setApprovals,
    approvalsRef,
    streams,
    setStreams,
    streamsRef,
    tasks,
    setTasks,
    tasksRef,
    space,
    setSpace,
    spaceEpochRef,
    freshTasksOf,
    setFreshTasksOf,
    memoriesLoaded,
    setMemoriesLoaded,
    bindings,
    setBindings,
    skills,
    setSkills,
    presence,
    setPresence,
    typing,
    setTyping,
  };
}

function usePagingState(initialCache: SpaceCacheEntry | undefined) {
  const [olderCursor, setOlderCursor] = useState<string | null>(initialCache?.olderCursor ?? null);
  const olderCursorRef = useRef<string | null>(null);
  olderCursorRef.current = olderCursor;
  const [newerCursor, setNewerCursor] = useState<string | null>(null);
  const newerCursorRef = useRef<string | null>(null);
  newerCursorRef.current = newerCursor;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  loadingOlderRef.current = loadingOlder;
  const [loadingNewer, setLoadingNewer] = useState(false);
  const loadingNewerRef = useRef(false);
  loadingNewerRef.current = loadingNewer;
  const pageSeqRef = useRef(0);
  const [loadingPage, setLoadingPage] = useState(!initialCache?.messages);
  const [pagingError, setPagingError] = useState<string | null>(null);
  const [pendingLiveCount, setPendingLiveCount] = useState(0);
  return {
    olderCursor,
    setOlderCursor,
    olderCursorRef,
    newerCursor,
    setNewerCursor,
    newerCursorRef,
    loadingOlder,
    setLoadingOlder,
    loadingOlderRef,
    loadingNewer,
    setLoadingNewer,
    loadingNewerRef,
    pageSeqRef,
    loadingPage,
    setLoadingPage,
    pagingError,
    setPagingError,
    pendingLiveCount,
    setPendingLiveCount,
  };
}

function useLoadingState(initialCache: SpaceCacheEntry | undefined) {
  const sendFallbackTimersRef = useRef<Map<string, number>>(new Map());
  const lastSpaceIdRef = useRef<string>("");
  const [loadingSpace, setLoadingSpace] = useState(!initialCache?.space);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);
  const spaceFetchSeqRef = useRef(0);
  const probeTimesRef = useRef<number[]>([]);
  return {
    sendFallbackTimersRef,
    lastSpaceIdRef,
    loadingSpace,
    setLoadingSpace,
    loadError,
    setLoadError,
    spaceFetchSeqRef,
    probeTimesRef,
  };
}

function useUnreadMarks(roomUnread: RoomUnread | undefined) {
  const roomUnreadRef = useRef<RoomUnread | undefined>(roomUnread);
  roomUnreadRef.current = roomUnread;
  const manualUnreadRef = useRef<boolean>(false);
  const lastMarkedMsgRef = useRef<string>("");
  const capturedUnreadSpaceRef = useRef<string>("");
  const [newSinceAt, setNewSinceAt] = useState<string | null>(null);
  return {
    roomUnreadRef,
    manualUnreadRef,
    lastMarkedMsgRef,
    capturedUnreadSpaceRef,
    newSinceAt,
    setNewSinceAt,
  };
}

function usePanelState() {
  const [asideTab, setAsideTab] = useState<AsideTab>("overview");
  const [threadRoot, setThreadRoot] = useState<Message | null>(null);
  const [focusNotice, setFocusNotice] = useState<string | null>(null);
  const [focusThreadReplyId, setFocusThreadReplyId] = useState<string | null>(null);
  const [citationTarget, setCitationTarget] = useState<CitationTarget | null>(null);
  const [proofTarget, setProofTarget] = useState<ProofTarget | null>(null);
  const [lineageReq, setLineageReq] = useState<{
    messageId?: string;
    artifactId?: string;
    taskId?: string;
  } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [divergeMessage, setDivergeMessage] = useState<Message | null>(null);
  const [divergePrompt, setDivergePrompt] = useState("");
  const [divergeName, setDivergeName] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [diffReq, setDiffReq] = useState<DiffRequest | null>(null);
  const [diverging, setDiverging] = useState(false);
  const [artifactFull, setArtifactFull] = useState(false);
  const returnThreadRef = useRef<Message | null>(null);
  const proofReturnFocusRef = useRef<HTMLElement | null>(null);
  const citationSeqRef = useRef(0);
  const artifactDrawerRef = useRef<ArtifactDrawerHandle>(null);
  return {
    asideTab,
    setAsideTab,
    threadRoot,
    setThreadRoot,
    focusNotice,
    setFocusNotice,
    focusThreadReplyId,
    setFocusThreadReplyId,
    citationTarget,
    setCitationTarget,
    proofTarget,
    setProofTarget,
    lineageReq,
    setLineageReq,
    renaming,
    setRenaming,
    divergeMessage,
    setDivergeMessage,
    divergePrompt,
    setDivergePrompt,
    divergeName,
    setDivergeName,
    inviteOpen,
    setInviteOpen,
    diffReq,
    setDiffReq,
    diverging,
    setDiverging,
    artifactFull,
    setArtifactFull,
    returnThreadRef,
    proofReturnFocusRef,
    citationSeqRef,
    artifactDrawerRef,
  };
}

type UseRoomSessionOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  me: string;
  focusMessageIdRef: RefObject<string | undefined>;
  marks: ReturnType<typeof useUnreadMarks>;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loading: ReturnType<typeof useLoadingState>;
  cancelPendingSendRefresh: (taskId: string) => void;
  clearAllPendingSendRefreshes: () => void;
  panels: ReturnType<typeof usePanelState>;
  liveRef: RefObject<LiveHandle | null>;
  setHighlightedMessageId: Dispatch<SetStateAction<string | null>>;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  setLiveReviewTick: Dispatch<SetStateAction<number>>;
  setLiveMessageTick: Dispatch<SetStateAction<number>>;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  closeArtifactRef: RefObject<() => void>;
};

type ShowCachedRoomOptions = {
  spaceId: string;
  focusMessageIdRef: RefObject<string | undefined>;
  setHighlightedMessageId: Dispatch<SetStateAction<string | null>>;
  handledFocusRef: RefObject<string | null>;
  marks: ReturnType<typeof useUnreadMarks>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loading: ReturnType<typeof useLoadingState>;
  panels: ReturnType<typeof usePanelState>;
};

function showCachedRoom({
  spaceId,
  focusMessageIdRef,
  setHighlightedMessageId,
  handledFocusRef,
  marks,
  room,
  paging,
  loading,
  panels,
}: ShowCachedRoomOptions) {
  const { roomUnreadRef, manualUnreadRef, lastMarkedMsgRef, capturedUnreadSpaceRef, setNewSinceAt } = marks;
  const {
    setMessages,
    setFiles,
    filesRef,
    setMemories,
    memoriesRef,
    setApprovals,
    approvalsRef,
    setStreams,
    setTasks,
    setSpace,
    spaceEpochRef,
    setFreshTasksOf,
    setMemoriesLoaded,
    setBindings,
    setSkills,
    setPresence,
    setTyping,
  } = room;
  const {
    setOlderCursor,
    setNewerCursor,
    setLoadingOlder,
    setLoadingNewer,
    setLoadingPage,
    setPagingError,
    setPendingLiveCount,
  } = paging;
  const { lastSpaceIdRef, setLoadingSpace, setLoadError } = loading;
  const { setFocusNotice, setFocusThreadReplyId, returnThreadRef, citationSeqRef } = panels;

  lastSpaceIdRef.current = spaceId;
  returnThreadRef.current = null;
  citationSeqRef.current++;
  const initialFocus = focusMessageIdRef.current ?? null;
  handledFocusRef.current = initialFocus;
  manualUnreadRef.current = false;
  lastMarkedMsgRef.current = "";
  const initialUnread = roomUnreadRef.current;
  if (initialUnread && (initialUnread.unread > 0 || initialUnread.marked_unread)) {
    capturedUnreadSpaceRef.current = spaceId;
    setNewSinceAt(initialUnread.last_read_at);
  } else {
    capturedUnreadSpaceRef.current = "";
    setNewSinceAt(null);
  }
  const cached = initialFocus ? undefined : getCachedSpace(spaceId);
  setSpace(cached?.space);
  setMessages(cached?.messages ?? []);
  setOlderCursor(cached?.olderCursor ?? null);
  setNewerCursor(null);
  setLoadingPage(!cached?.messages);
  setLoadingOlder(false);
  setLoadingNewer(false);
  setPagingError(null);
  setFocusNotice(null);
  setHighlightedMessageId(null);
  setFocusThreadReplyId(null);
  setPendingLiveCount(0);
  setMemoriesLoaded(Boolean(cached?.memories));
  const initialFiles = cached?.files ?? [];
  const initialMemories = cached?.memories ?? [];
  filesRef.current = initialFiles;
  memoriesRef.current = initialMemories;
  approvalsRef.current = [];
  setFiles(initialFiles);
  setMemories(initialMemories);
  setApprovals([]);
  setTasks(cached?.tasks ?? []);
  setFreshTasksOf(undefined);
  setPresence(cached?.presence ?? []);
  setBindings(cached?.bindings ?? []);
  setSkills(cached?.skills ?? []);
  setTyping([]);
  setStreams({});
  setLoadingSpace(!cached?.space);
  spaceEpochRef.current = cached?.space?.current_epoch ?? null;
  setLoadError(undefined);
  return initialFocus;
}

type OpenLinkedArtifactOptions = {
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  setActiveArtifact: Dispatch<
    SetStateAction<{
      id: string;
      page?: number | null;
      ord?: number | null;
      highlight?: string | null;
      anchor?: ReviewAnchor | null;
      jump?: number;
      commentId?: string | null;
      reviewId?: string | null;
    } | null>
  >;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  panels: ReturnType<typeof usePanelState>;
};

function openLinkedArtifact({
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  setActiveArtifact,
  setShareMessage,
  panels,
}: OpenLinkedArtifactOptions) {
  const {
    setThreadRoot,
    setCitationTarget,
    setProofTarget,
    setLineageReq,
    setRenaming,
    setDivergeMessage,
    setDivergePrompt,
    setDivergeName,
    setInviteOpen,
    setDiffReq,
  } = panels;

  const urlParams = new URLSearchParams(window.location.search);
  setActiveArtifact(
    initialArtifactId
      ? {
          id: initialArtifactId,
          page: initialArtifactPage ?? null,
          highlight: initialArtifactHighlight ?? null,
          commentId: initialArtifactCommentId ?? urlParams.get("comment"),
          reviewId: initialArtifactReviewId ?? urlParams.get("review"),
        }
      : null,
  );
  setCitationTarget(null);
  setProofTarget(null);
  setShareMessage(null);
  setThreadRoot(null);
  setDivergeMessage(null);
  setDivergePrompt("");
  setDivergeName("");
  setInviteOpen(false);
  setDiffReq(null);
  setLineageReq(null);
  setRenaming(false);
}

type ClearRevokedRoomOptions = {
  spaceId: string;
  setActiveArtifact: Dispatch<
    SetStateAction<{
      id: string;
      page?: number | null;
      ord?: number | null;
      highlight?: string | null;
      anchor?: ReviewAnchor | null;
      jump?: number;
      commentId?: string | null;
      reviewId?: string | null;
    } | null>
  >;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  room: ReturnType<typeof useRoomState>;
  panels: ReturnType<typeof usePanelState>;
};

function clearRevokedRoom({
  spaceId,
  setActiveArtifact,
  setShareMessage,
  room,
  panels,
}: ClearRevokedRoomOptions) {
  const {
    setMessages,
    setFiles,
    filesRef,
    setMemories,
    memoriesRef,
    setApprovals,
    approvalsRef,
    setStreams,
    setTasks,
    setSpace,
  } = room;
  const {
    setThreadRoot,
    setCitationTarget,
    setProofTarget,
    setLineageReq,
    setDivergeMessage,
    setInviteOpen,
    setDiffReq,
  } = panels;

  invalidateSpaceCache(spaceId);
  clearArtifactBytesCache();
  invalidateArtifactDetail();
  filesRef.current = [];
  memoriesRef.current = [];
  approvalsRef.current = [];
  setSpace(undefined);
  setMessages([]);
  setFiles([]);
  setMemories([]);
  setTasks([]);
  setApprovals([]);
  setStreams({});
  setThreadRoot(null);
  setActiveArtifact(null);
  setCitationTarget(null);
  setProofTarget(null);
  setShareMessage(null);
  setDivergeMessage(null);
  setInviteOpen(false);
  setDiffReq(null);
  setLineageReq(null);
}

type ApplyRoomUpdateOptions = {
  spaceId: string;
  me: string;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  closeArtifactRef: RefObject<() => void>;
  room: ReturnType<typeof useRoomState>;
  u: LiveUpdate;
  ep: number;
};

function applyRoomUpdate({
  spaceId,
  me,
  callbacksRef,
  activeArtifactRef,
  closeArtifactRef,
  room,
  u,
  ep,
}: ApplyRoomUpdateOptions) {
  const {
    setMessages,
    setFiles,
    filesRef,
    setMemories,
    memoriesRef,
    setApprovals,
    approvalsRef,
    setMemoriesLoaded,
    setPresence,
    setTyping,
  } = room;

  if (u.approvals) {
    if (approvalsSignature(u.approvals) !== approvalsSignature(approvalsRef.current)) {
      approvalsRef.current = u.approvals;
      setApprovals(u.approvals);
      callbacksRef.current.onRefreshSpaces();
    }
  }
  if (u.files) {
    const prevFiles = filesRef.current;
    if (filesSignature(u.files) !== filesSignature(prevFiles)) {
      filesRef.current = u.files;
      invalidateArtifactDetail();
      const nextIds = new Set(u.files.map((f) => f.artifact_id));
      const vanishedById = new Map<string, Partial<Artifact>>();
      for (const f of prevFiles) {
        if (!nextIds.has(f.artifact_id)) vanishedById.set(f.artifact_id, f);
      }
      if (vanishedById.size > 0) {
        if (activeArtifactRef.current && vanishedById.has(activeArtifactRef.current.id)) {
          closeArtifactRef.current();
          toast.info("This item was removed from the room");
        }
        setMessages((prev) => markRemovedArtifactsInMessages(prev, vanishedById));
      }
      setFiles(u.files);
      setCachedSpace(spaceId, { files: u.files }, ep);
    }
  }
  if (u.memories) {
    setMemoriesLoaded(true);
    if (memoriesSignature(u.memories) !== memoriesSignature(memoriesRef.current)) {
      memoriesRef.current = u.memories;
      setMemories(u.memories);
      setCachedSpace(spaceId, { memories: u.memories }, ep);
    }
  }
  if (u.presence) {
    setPresence(u.presence);
  }
  if (u.typing) {
    setTyping(u.typing.filter((p) => p.principal_id !== me));
  }
}

function useRoomSession({
  spaceId,
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  me,
  focusMessageIdRef,
  marks,
  callbacksRef,
  room,
  paging,
  loading,
  cancelPendingSendRefresh,
  clearAllPendingSendRefreshes,
  panels,
  liveRef,
  setHighlightedMessageId,
  scrollToBottom,
  roomLoading,
  setLiveReviewTick,
  setLiveMessageTick,
  activeArtifactRef,
  closeArtifactRef,
}: UseRoomSessionOptions) {
  const {
    refreshTasks,
    setActiveArtifact,
    setShareMessage,
    loadSpaceInitial,
    refreshSpaceData,
    handledFocusRef,
  } = roomLoading;

  const { setMessages, messagesRef, setStreams, setSpace, spaceEpochRef } = room;
  const { olderCursorRef, newerCursorRef, setPendingLiveCount } = paging;
  const { lastSpaceIdRef, spaceFetchSeqRef, probeTimesRef } = loading;

  useEffect(() => {
    const initialFocus = showCachedRoom({
      spaceId,
      focusMessageIdRef,
      setHighlightedMessageId,
      handledFocusRef,
      marks,
      room,
      paging,
      loading,
      panels,
    });
    openLinkedArtifact({
      initialArtifactId,
      initialArtifactPage,
      initialArtifactHighlight,
      initialArtifactCommentId,
      initialArtifactReviewId,
      setActiveArtifact,
      setShareMessage,
      panels,
    });

    void loadSpaceInitial(spaceId, initialFocus);

    let firstBatchSeen = false;
    const liveIds = new Set<string>();
    let reconnectSyncing = false;
    let skippedReconnectSnap = false;
    let sawLiveDuringReconnect = false;
    const heardOf = new Set<string>();
    let forgetEnded: number | undefined;
    let streamRaf: number | undefined;
    let streamTimer: number | undefined;
    let pendingStreamEvents: StreamEvent[] = [];
    let lastStreamFlushAt = 0;
    let lastStreamKind: string | null = null;
    const seenStreamTasks = new Set<string>();

    const cancelPendingStreams = () => {
      if (streamRaf !== undefined) {
        window.cancelAnimationFrame(streamRaf);
        streamRaf = undefined;
      }
      if (streamTimer !== undefined) {
        window.clearTimeout(streamTimer);
        streamTimer = undefined;
      }
      pendingStreamEvents = [];
      lastStreamKind = null;
      seenStreamTasks.clear();
    };

    const flushPendingStreams = () => {
      if (streamRaf !== undefined) {
        window.cancelAnimationFrame(streamRaf);
        streamRaf = undefined;
      }
      if (streamTimer !== undefined) {
        window.clearTimeout(streamTimer);
        streamTimer = undefined;
      }
      if (pendingStreamEvents.length === 0) return;
      const batch = pendingStreamEvents;
      pendingStreamEvents = [];
      lastStreamFlushAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      setStreams((prev) => {
        let next = prev;
        for (const ev of batch) next = reduceStreamEvent(next, ev);
        return next;
      });
      if (newerCursorRef.current === null) scrollToBottom();
    };

    const handle = live(spaceId, (u: LiveUpdate) => {
      if (lastSpaceIdRef.current !== spaceId) return;
      const ep = getCacheEpoch();
      if (u.closedCode === 4401) {
        const now = Date.now();
        probeTimesRef.current = probeTimesRef.current.filter((t) => now - t < 10_000);
        if (probeTimesRef.current.length >= 2) {
          callbacksRef.current.onAuthExpired();
          return;
        }
        probeTimesRef.current.push(now);
        void api
          .me()
          .then(() => {
            if (lastSpaceIdRef.current === spaceId) handle.reconnect();
          })
          .catch(() => callbacksRef.current.onAuthExpired());
        return;
      }
      const clearRevokedSpace = () => {
        cancelPendingStreams();
        window.clearTimeout(forgetEnded);
        clearRevokedRoom({
          spaceId,
          setActiveArtifact,
          setShareMessage,
          room,
          panels,
        });
        callbacksRef.current.onSpaceMissing?.();
      };
      if (u.closedCode === 4403 || u.closedCode === 4404) {
        clearRevokedSpace();
        return;
      }
      if (u.reconnected) {
        cancelPendingStreams();
        heardOf.clear();
        window.clearTimeout(forgetEnded);
        reconnectSyncing = true;
        skippedReconnectSnap = false;
        sawLiveDuringReconnect = false;
        void refreshSpaceData(spaceId).finally(() => {
          reconnectSyncing = false;
          if (lastSpaceIdRef.current !== spaceId) return;
          forgetEnded = window.setTimeout(
            () =>
              setStreams((prev) =>
                Object.fromEntries(Object.entries(prev).filter(([id]) => heardOf.has(id))),
              ),
            1000,
          );
          if (sawLiveDuringReconnect && lastSpaceIdRef.current === spaceId) {
            sawLiveDuringReconnect = false;
            void refreshSpaceData(spaceId);
          }
        });
        return;
      }
      if (u.messages && u.messages.length > 0) {
        flushPendingStreams();
        for (const m of u.messages) {
          if (m.task_id) cancelPendingSendRefresh(m.task_id);
        }
        setLiveMessageTick((n) => n + 1);
        const arrived = firstBatchSeen ? u.messages.filter((m) => !liveIds.has(m.message_id)) : [];
        firstBatchSeen = true;
        for (const m of u.messages) liveIds.add(m.message_id);
        if (reconnectSyncing) {
          if (!skippedReconnectSnap) {
            skippedReconnectSnap = true;
          } else {
            sawLiveDuringReconnect = true;
          }
        } else if (newerCursorRef.current !== null) {
          if (arrived.length > 0) setPendingLiveCount((c) => c + arrived.length);
          setMessages((prev) => {
            const byId = new Set(prev.map((m) => m.message_id));
            const overlapping = u.messages!.filter((m) => byId.has(m.message_id));
            return overlapping.length > 0 ? mergeIncrementalMessages(prev, overlapping) : prev;
          });
        } else {
          mergeIncomingMessages({
            spaceId,
            messagesRef,
            setMessages,
            olderCursorRef,
            scrollToBottom,
            refreshSpaceData,
            u,
            ep,
          });
        }
        clearAnsweredStreams({ spaceId, me, callbacksRef, setStreams, refreshTasks, u });
      }
      applyRoomUpdate({
        spaceId,
        me,
        callbacksRef,
        activeArtifactRef,
        closeArtifactRef,
        room,
        u,
        ep,
      });
      if (u.stream) {
        const ev = u.stream;
        heardOf.add(ev.task_id);
        cancelPendingSendRefresh(ev.task_id);
        const isThrottleableDelta = ev.kind === "token" || ev.kind === "thinking" || ev.kind === "writing";
        const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
        const isFirstForTask = !seenStreamTasks.has(ev.task_id);
        seenStreamTasks.add(ev.task_id);
        const phaseChanged = ev.kind !== lastStreamKind;
        lastStreamKind = ev.kind ?? null;
        pendingStreamEvents.push(ev);
        if (!isThrottleableDelta || isFirstForTask || phaseChanged || nowMs - lastStreamFlushAt >= 16) {
          flushPendingStreams();
        } else {
          if (streamRaf === undefined) {
            streamRaf = window.requestAnimationFrame(flushPendingStreams);
          }
          if (streamTimer === undefined) {
            streamTimer = window.setTimeout(flushPendingStreams, 100);
          }
        }
        if (ev.kind === "clear") {
          seenStreamTasks.delete(ev.task_id);
          setLiveMessageTick((n) => n + 1);
          clearRecentRoomTask(me, spaceId, ev.task_id);
          refreshTasks(spaceId);
        }
      }
      if (u.event === "comment" || u.event === "review") {
        invalidateArtifactDetail();
        setLiveReviewTick((n) => n + 1);
      }
      if (u.space_event?.kind === "question") {
        setLiveMessageTick((n) => n + 1);
        refreshTasks(spaceId);
        callbacksRef.current.onRefreshSpaces();
      }
      applySpaceEvent({
        spaceId,
        callbacksRef,
        spaceEpochRef,
        setSpace,
        lastSpaceIdRef,
        spaceFetchSeqRef,
        u,
        ep,
        clearRevokedSpace,
      });
    });

    liveRef.current = handle;
    return () => {
      cancelPendingStreams();
      window.clearTimeout(forgetEnded);
      clearAllPendingSendRefreshes();
      handle.close();
      if (liveRef.current === handle) liveRef.current = null;
    };
  }, [spaceId, me, loadSpaceInitial, refreshSpaceData, scrollToBottom]);
}

type UseRoomWindowEventsOptions = {
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  panels: ReturnType<typeof usePanelState>;
  composerRef: RefObject<SpaceComposerHandle | null>;
  roomLoading: ReturnType<typeof useRoomLoading>;
  roomPanelClosing: ReturnType<typeof useRoomPanelClosing>;
  mobileAsideOpen: boolean;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
};

function useRoomWindowEvents({
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  panels,
  composerRef,
  roomLoading,
  roomPanelClosing,
  mobileAsideOpen,
  setMobileAsideOpen,
}: UseRoomWindowEventsOptions) {
  const { setActiveArtifact, shareMessage, setShareMessage } = roomLoading;
  const { activeArtifactRef, closeProof, closeCitation } = roomPanelClosing;

  const {
    threadRoot,
    setThreadRoot,
    citationTarget,
    proofTarget,
    lineageReq,
    divergeMessage,
    setDivergeMessage,
    inviteOpen,
    diffReq,
    diverging,
    returnThreadRef,
  } = panels;

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const commentId = initialArtifactCommentId ?? urlParams.get("comment");
    const reviewId = initialArtifactReviewId ?? urlParams.get("review");
    if (activeArtifactRef.current && activeArtifactRef.current.id !== initialArtifactId)
      returnThreadRef.current = null;
    setActiveArtifact((prev) => {
      if (!initialArtifactId) return null;
      if (
        prev?.id === initialArtifactId &&
        (prev.page ?? null) === (initialArtifactPage ?? null) &&
        (prev.highlight ?? null) === (initialArtifactHighlight ?? null) &&
        (prev.commentId ?? null) === (commentId ?? null) &&
        (prev.reviewId ?? null) === (reviewId ?? null)
      ) {
        return prev;
      }
      return {
        id: initialArtifactId,
        page: initialArtifactPage ?? null,
        highlight: initialArtifactHighlight ?? null,
        commentId,
        reviewId,
      };
    });
  }, [
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
  ]);
  useEffect(() => {
    let lastW = window.innerWidth;
    const onResize = () => {
      const w = window.innerWidth;
      if (w !== lastW) {
        lastW = w;
        if (w > 740) setMobileAsideOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest(".office-canvas")) return;
      if (diffReq || lineageReq || inviteOpen) return;
      if (divergeMessage) {
        if (!diverging) {
          e.preventDefault();
          setDivergeMessage(null);
        }
        return;
      }
      if (proofTarget) {
        if (e.target instanceof Element && e.target.closest(".proof-drawer") && typingInField(e.target))
          return;
        e.preventDefault();
        closeProof();
        return;
      }
      if (citationTarget) {
        e.preventDefault();
        closeCitation();
        return;
      }
      if (shareMessage) {
        e.preventDefault();
        setShareMessage(null);
        return;
      }
      if (threadRoot) {
        if (e.target instanceof Element && e.target.closest(".thread-drawer") && typingInField(e.target))
          return;
        e.preventDefault();
        setThreadRoot(null);
        return;
      }
      if (mobileAsideOpen) {
        e.preventDefault();
        setMobileAsideOpen(false);
        return;
      }
      if (composerRef.current?.dismissEscape()) return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    divergeMessage,
    diverging,
    diffReq,
    lineageReq,
    inviteOpen,
    proofTarget,
    citationTarget,
    shareMessage,
    threadRoot,
    mobileAsideOpen,
  ]);
}

type UseRoomMessagingOptions = {
  spaceId: string;
  pendingPrompt: { id: number; text: string; skill?: Skill; send?: boolean } | null | undefined;
  me: string;
  onRefreshSpaces: () => void;
  onSelectSpace: (spaceId: string) => void;
  canModelPicker: boolean;
  canSandboxPython: boolean;
  canVerification: boolean;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  newerCursorRef: RefObject<string | null>;
  lastSpaceIdRef: RefObject<string>;
  modelPref: ThreadModelPref;
  liveRef: RefObject<LiveHandle | null>;
  scrollToBottom: (force?: boolean) => void;
  refreshTasks: (sid: string) => void;
  refreshSpaceData: (sid: string) => Promise<void>;
  scheduleSendFallbackRefresh: (sid: string, taskId: string) => void;
  jumpToLatest: () => Promise<void>;
  pinnedByMessageId: Map<string, RoomMemory>;
  activeTaskId: string | null;
};

function useRoomMessaging({
  spaceId,
  pendingPrompt,
  me,
  onRefreshSpaces,
  onSelectSpace,
  canModelPicker,
  canSandboxPython,
  canVerification,
  callbacksRef,
  room,
  newerCursorRef,
  lastSpaceIdRef,
  modelPref,
  liveRef,
  scrollToBottom,
  refreshTasks,
  refreshSpaceData,
  scheduleSendFallbackRefresh,
  jumpToLatest,
  pinnedByMessageId,
  activeTaskId,
}: UseRoomMessagingOptions) {
  const optimisticSends = useRoomPendingSends(me, spaceId);
  useEffect(() => mountRoomOwner(me, spaceId), [me, spaceId]);
  const { dispatchSteerRef, runOptimisticSend } = useOptimisticSend({
    onRefreshSpaces,
    canModelPicker,
    canSandboxPython,
    canVerification,
    room,
    newerCursorRef,
    modelPref,
    liveRef,
    scrollToBottom,
    lastSpaceIdRef,
    refreshSpaceData,
    scheduleSendFallbackRefresh,
    jumpToLatest,
  });
  const handleSend = useSendMessage({
    spaceId,
    pendingPrompt,
    me,
    callbacksRef,
    room,
    newerCursorRef,
    scrollToBottom,
    jumpToLatest,
    runOptimisticSend,
  });
  const [sending, setSending] = useState(false);
  const handleRunSkill = useSkillRun({
    spaceId,
    onRefreshSpaces,
    newerCursorRef,
    modelPref,
    scrollToBottom,
    lastSpaceIdRef,
    refreshSpaceData,
    jumpToLatest,
    setSending,
  });
  const handleSteer = useSteering({
    spaceId,
    me,
    room,
    newerCursorRef,
    scrollToBottom,
    lastSpaceIdRef,
    refreshTasks,
    jumpToLatest,
    activeTaskId,
    dispatchSteerRef,
    runOptimisticSend,
  });
  const { handleRerun, handleCancelTask, handlePinMessage, handleUnpinMemory } = useMessageActions({
    spaceId,
    onRefreshSpaces,
    onSelectSpace,
    room,
    modelPref,
    scrollToBottom,
    lastSpaceIdRef,
    refreshSpaceData,
    pinnedByMessageId,
    setSending,
  });
  return {
    optimisticSends,
    runOptimisticSend,
    handleSend,
    sending,
    handleRunSkill,
    handleSteer,
    handleRerun,
    handleCancelTask,
    handlePinMessage,
    handleUnpinMemory,
  };
}

type RemoveScenarioFromRoomOptions = {
  spaceId: string;
  room: ReturnType<typeof useRoomState>;
  lastSpaceIdRef: RefObject<string>;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  closeArtifactRef: RefObject<() => void>;
  artifact: Artifact;
};

async function removeScenarioFromRoom({
  spaceId,
  room,
  lastSpaceIdRef,
  activeArtifactRef,
  closeArtifactRef,
  artifact,
}: RemoveScenarioFromRoomOptions): Promise<boolean> {
  const { setMessages, setFiles, filesRef } = room;

  const targetSpaceId = spaceId;
  const ep = getCacheEpoch();
  const seriesKey = artifact.series_id || artifact.artifact_id;
  const removedById = new Map<string, Partial<Artifact>>();
  for (const x of filesRef.current) {
    if ((x.series_id || x.artifact_id) === seriesKey) {
      removedById.set(x.artifact_id, x);
    }
  }
  if (!removedById.has(artifact.artifact_id)) {
    removedById.set(artifact.artifact_id, artifact);
  }
  setFiles((prev) => {
    const optimistic = prev.filter((x) => (x.series_id || x.artifact_id) !== seriesKey);
    setCachedSpace(targetSpaceId, { files: optimistic }, ep);
    return optimistic;
  });
  const finalizeRemoval = (showToast = true) => {
    if (lastSpaceIdRef.current !== targetSpaceId) return;
    if (activeArtifactRef.current && removedById.has(activeArtifactRef.current.id)) {
      closeArtifactRef.current();
    }
    setMessages((prev) => {
      const updated = markRemovedArtifactsInMessages(prev, removedById);
      if (updated !== prev) setCachedSpace(targetSpaceId, { messages: updated }, ep);
      return updated;
    });
    if (showToast) {
      toast.success(`Removed “${artifact.title || artifact.name}” from this room`);
    }
  };
  try {
    await scenariosApi.remove(artifact.artifact_id);
    finalizeRemoval();
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      finalizeRemoval();
      return true;
    }
    void api
      .artifacts(targetSpaceId)
      .then((fresh) => {
        setCachedSpace(targetSpaceId, { files: fresh }, ep);
        if (lastSpaceIdRef.current === targetSpaceId) {
          setFiles(fresh);
          const stillThere = fresh.some((f) => (f.series_id || f.artifact_id) === seriesKey);
          if (!stillThere) finalizeRemoval(false);
        }
      })
      .catch(() => invalidateSpaceCache(targetSpaceId));
    toast.error((err as Error).message || "Could not remove calculator");
  }
  return false;
}

type UseRowActionsOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  room: ReturnType<typeof useRoomState>;
  lastSpaceIdRef: RefObject<string>;
  panels: ReturnType<typeof usePanelState>;
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  closeArtifact: () => void;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  initialArtifactIdRef: RefObject<string | undefined>;
  closeArtifactRef: RefObject<() => void>;
  closeProof: () => void;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  openDiverge: (m: Message) => void;
};

type UseEvidenceOpeningOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  lastSpaceIdRef: RefObject<string>;
  panels: ReturnType<typeof usePanelState>;
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  closeArtifact: () => void;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  initialArtifactIdRef: RefObject<string | undefined>;
  closeArtifactRef: RefObject<() => void>;
  closeProof: () => void;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  openDiverge: (m: Message) => void;
  room: ReturnType<typeof useRoomState>;
};

function useEvidenceOpening({
  spaceId,
  initialArtifactId,
  onRefreshSpaces,
  onApprovalsChanged,
  onOpenTask,
  lastSpaceIdRef,
  panels,
  activeArtifact,
  setShareMessage,
  markThreadSeen,
  openArtifact,
  closeArtifact,
  activeArtifactRef,
  initialArtifactIdRef,
  closeArtifactRef,
  closeProof,
  setMobileAsideOpen,
  roomMessaging,
  openDiverge,
  room,
}: UseEvidenceOpeningOptions) {
  const { messages, files, setFiles, filesRef } = room;

  const {
    setThreadRoot,
    setFocusThreadReplyId,
    setCitationTarget,
    proofTarget,
    setProofTarget,
    lineageReq,
    setLineageReq,
    divergeMessage,
    inviteOpen,
    diffReq,
    returnThreadRef,
    proofReturnFocusRef,
    citationSeqRef,
  } = panels;
  const { handleRerun, handleCancelTask, handlePinMessage, handleUnpinMemory } = roomMessaging;

  const openProof = useCallback((next: ProofTarget) => {
    ifDiscardable(() => {
      const cur = document.activeElement;
      if (cur instanceof HTMLElement && !cur.closest(".proof-drawer")) {
        proofReturnFocusRef.current = cur;
      }
      citationSeqRef.current++;
      returnThreadRef.current = null;
      closeEvidencePanel({ force: true });
      if (activeArtifactRef.current || initialArtifactIdRef.current) closeArtifactRef.current();
      setCitationTarget(null);
      setShareMessage(null);
      setThreadRoot(null);
      setFocusThreadReplyId(null);
      setMobileAsideOpen(false);
      setProofTarget(next);
    });
  }, []);
  const { proofActionsApi, liveProofTarget } = useProofActions({
    messages,
    files,
    proofTarget,
    setProofTarget,
    closeProof,
    openProof,
  });
  const showCitationPanel = (target: CitationTarget, fromThread: Message | null) => {
    ifDiscardable(() => {
      closeEvidencePanel({ force: true });
      if (activeArtifact || initialArtifactId) closeArtifact();
      setProofTarget(null);
      setShareMessage(null);
      returnThreadRef.current = fromThread;
      setThreadRoot(null);
      setFocusThreadReplyId(null);
      setMobileAsideOpen(false);
      setCitationTarget(target);
    });
  };

  const openCitation = (target: CitationTarget, opts?: { fromThread?: Message | null }) => {
    const seq = ++citationSeqRef.current;
    const fromThread = opts?.fromThread ?? null;
    const id = target.artifactId;
    const stale = () => seq !== citationSeqRef.current || lastSpaceIdRef.current !== spaceId;
    const showPanel = () => {
      if (!stale()) showCitationPanel(target, fromThread);
    };
    if (!id) return showPanel();
    const openFile = () => {
      const show = (at?: Located) => {
        if (!stale())
          rowActionRef.current.openArtifact(id, at?.page, at?.quote, at?.ord, {
            anchor: at?.anchor,
            fromThread,
          });
      };
      if (!target.claimContext && !target.quote) show();
      else locateCitation(target).then(show, () => show());
    };
    if (filesRef.current.some((f) => f.artifact_id === id)) return openFile();
    api.artifacts(spaceId).then((list) => {
      if (stale()) return;
      if (!list.some((f) => f.artifact_id === id)) return showPanel();
      filesRef.current = list;
      setFiles(list);
      openFile();
    }, showPanel);
  };
  const openShare = (m: Message) => {
    ifDiscardable(() => {
      citationSeqRef.current++;
      returnThreadRef.current = null;
      closeEvidencePanel({ force: true });
      if (activeArtifact || initialArtifactId) closeArtifact();
      setCitationTarget(null);
      setProofTarget(null);
      setThreadRoot(null);
      setFocusThreadReplyId(null);
      setMobileAsideOpen(false);
      setShareMessage(m);
    });
  };
  const openThread = (m: Message) => {
    ifDiscardable(() => {
      citationSeqRef.current++;
      returnThreadRef.current = null;
      closeEvidencePanel({ force: true });
      if (activeArtifact || initialArtifactId) closeArtifact();
      setCitationTarget(null);
      setProofTarget(null);
      setShareMessage(null);
      setMobileAsideOpen(false);
      setFocusThreadReplyId(null);
      setThreadRoot(m);
      markThreadSeen(m.message_id, m.last_reply_at);
    });
  };
  useEffect(() => {
    if (divergeMessage || inviteOpen || diffReq || lineageReq) {
      closeEvidencePanel();
    }
  }, [divergeMessage, inviteOpen, diffReq, lineageReq]);
  const rowActionRef = useRef({
    openCitation,
    openArtifact,
    openThread,
    onOpenTask,
    handleCancelTask,
    handlePinMessage,
    handleUnpinMemory,
    openShare,
    openDiverge,
    handleRerun,
    onRefreshSpaces,
    onApprovalsChanged,
    spaceId,
  });
  rowActionRef.current = {
    openCitation,
    openArtifact,
    openThread,
    onOpenTask,
    handleCancelTask,
    handlePinMessage,
    handleUnpinMemory,
    openShare,
    openDiverge,
    handleRerun,
    onRefreshSpaces,
    onApprovalsChanged,
    spaceId,
  };
  return { setLineageReq, proofActionsApi, liveProofTarget, openCitation, rowActionRef };
}

function useRowActions({
  spaceId,
  initialArtifactId,
  onRefreshSpaces,
  onApprovalsChanged,
  onOpenTask,
  room,
  lastSpaceIdRef,
  panels,
  activeArtifact,
  setShareMessage,
  markThreadSeen,
  openArtifact,
  closeArtifact,
  activeArtifactRef,
  initialArtifactIdRef,
  closeArtifactRef,
  closeProof,
  setMobileAsideOpen,
  roomMessaging,
  openDiverge,
}: UseRowActionsOptions) {
  const { setApprovals } = room;
  const { setLineageReq, proofActionsApi, liveProofTarget, openCitation, rowActionRef } = useEvidenceOpening({
    spaceId,
    initialArtifactId,
    onRefreshSpaces,
    onApprovalsChanged,
    onOpenTask,
    lastSpaceIdRef,
    panels,
    activeArtifact,
    setShareMessage,
    markThreadSeen,
    openArtifact,
    closeArtifact,
    activeArtifactRef,
    initialArtifactIdRef,
    closeArtifactRef,
    closeProof,
    setMobileAsideOpen,
    roomMessaging,
    openDiverge,
    room,
  });
  const stableInspectCitation = useCallback((t: CitationTarget) => rowActionRef.current.openCitation(t), []);
  const stableOpenArtifact = useCallback((id: string) => rowActionRef.current.openArtifact(id), []);
  const stableOpenThread = useCallback((m: Message) => rowActionRef.current.openThread(m), []);
  const stableOpenTask = useCallback((tid: string) => rowActionRef.current.onOpenTask(tid), []);
  const stableCancelTask = useCallback((tid: string) => void rowActionRef.current.handleCancelTask(tid), []);
  const stablePin = useCallback((m: Message) => void rowActionRef.current.handlePinMessage(m), []);
  const stableUnpin = useCallback((memId: string) => void rowActionRef.current.handleUnpinMemory(memId), []);
  const stableShare = useCallback((m: Message) => rowActionRef.current.openShare(m), []);
  const stableDiverge = useCallback((m: Message) => rowActionRef.current.openDiverge(m), []);
  const stableLineage = useCallback((m: Message) => setLineageReq({ messageId: m.message_id }), []);
  const stableApprovalDecided = useCallback(() => {
    const sid = rowActionRef.current.spaceId;
    void api.approvals().then((a) => {
      if (lastSpaceIdRef.current !== sid) return;
      setApprovals(a.filter((x) => !x.space_id || x.space_id === sid));
    });
    (rowActionRef.current.onApprovalsChanged ?? rowActionRef.current.onRefreshSpaces)();
  }, []);
  const stableQuestionAnswered = useCallback(() => {
    (rowActionRef.current.onApprovalsChanged ?? rowActionRef.current.onRefreshSpaces)();
  }, []);
  const stableRerun = useCallback((m: Message) => void rowActionRef.current.handleRerun(m), []);
  return {
    proofActionsApi,
    liveProofTarget,
    openCitation,
    stableInspectCitation,
    stableOpenArtifact,
    stableOpenThread,
    stableOpenTask,
    stableCancelTask,
    stablePin,
    stableUnpin,
    stableShare,
    stableDiverge,
    stableLineage,
    stableApprovalDecided,
    stableQuestionAnswered,
    stableRerun,
  };
}

type RoomHeaderProps = {
  spaceId: string;
  me: string;
  roomUnread: RoomUnread | undefined;
  hasUnreadOtherRooms: boolean;
  notificationCount: number;
  unreadCap: number;
  onOpenMobileNav: (() => void) | undefined;
  onOpenNotifications: (() => void) | undefined;
  onMarkRoomUnread: ((spaceId: string, messageId?: string) => void) | undefined;
  onToggleRoomMute: ((spaceId: string, muted: boolean) => void) | undefined;
  onOpenTask: (taskId: string) => void;
  manualUnreadRef: RefObject<boolean>;
  room: ReturnType<typeof useRoomState>;
  loadingSpace: boolean;
  panels: ReturnType<typeof usePanelState>;
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  closeArtifact: () => void;
  roomFocus: {
    mobileAsideOpen: boolean;
    setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
    asideOpen: boolean;
    setAsideOpen: Dispatch<SetStateAction<boolean>>;
  };
  mainStreams: StreamDraft[];
  roomActions: ReturnType<typeof useRoomActions>;
  kindIcon: JSX.Element;
  hasCustomRightDrawer: boolean;
};

function RoomHeader({
  spaceId,
  me,
  roomUnread,
  hasUnreadOtherRooms,
  notificationCount,
  unreadCap,
  onOpenMobileNav,
  onOpenNotifications,
  onMarkRoomUnread,
  onToggleRoomMute,
  onOpenTask,
  manualUnreadRef,
  room,
  loadingSpace,
  panels,
  activeArtifact,
  setShareMessage,
  closeArtifact,
  roomFocus,
  mainStreams,
  roomActions,
  kindIcon,
  hasCustomRightDrawer,
}: RoomHeaderProps) {
  const { handleCancelTask, closed, roomLifecycle } = roomActions;

  const { messages, files, approvals, tasks, space, freshTasksOf } = room;
  const { setLineageReq, renaming, setRenaming, setInviteOpen } = panels;

  return (
    <header className="space-head head">
      <SpaceHeadLead
        roomUnread={roomUnread}
        hasUnreadOtherRooms={hasUnreadOtherRooms}
        onOpenMobileNav={onOpenMobileNav}
        space={space}
        loadingSpace={loadingSpace}
        renaming={renaming}
        setRenaming={setRenaming}
        roomLifecycle={roomLifecycle}
        kindIcon={kindIcon}
      />

      <div className="space-head-acts">
        {onOpenNotifications && (
          <MobileInboxButton
            notificationCount={notificationCount}
            unreadCap={unreadCap}
            onOpenNotifications={onOpenNotifications}
          />
        )}
        {space?.kind === "private" && !closed && (
          <Button
            size="sm"
            variant="outline"
            className="space-invite-btn max-[640px]:w-[30px] max-[640px]:h-[30px] max-[640px]:px-0"
            aria-label="Invite"
            title="Invite people"
            onClick={() => setInviteOpen(true)}
          >
            <UserPlus size={13} />
            <span className="max-[640px]:hidden">Invite</span>
          </Button>
        )}
        <ChatRunSwimlane
          key={spaceId}
          me={me}
          tasks={tasks}
          tasksFresh={freshTasksOf === spaceId}
          messages={messages}
          streams={mainStreams}
          approvals={approvals}
          files={files}
          onOpenTask={onOpenTask}
          onCancelTask={(tid) => void handleCancelTask(tid)}
          onLineage={(tid) => setLineageReq({ taskId: tid })}
        />
        {space && (
          <RoomOptionsMenu
            roomUnread={roomUnread}
            onMarkRoomUnread={onMarkRoomUnread}
            onToggleRoomMute={onToggleRoomMute}
            space={space}
            manualUnreadRef={manualUnreadRef}
            setRenaming={setRenaming}
            closed={closed}
            roomLifecycle={roomLifecycle}
          />
        )}
        <AsideToggleButton
          activeArtifact={activeArtifact}
          panels={panels}
          setShareMessage={setShareMessage}
          roomFocus={roomFocus}
          closeArtifact={closeArtifact}
          hasCustomRightDrawer={hasCustomRightDrawer}
        />
      </div>
    </header>
  );
}

type RoomFeedStageProps = {
  spaceId: string;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  onOpenTask: (taskId: string) => void;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loadingSpace: boolean;
  loadError: string | undefined;
  modelPreference: ReturnType<typeof useModelPreference>;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  isThreadUnread: (m: Message) => boolean;
  firstUnreadMessageId: string | null;
  taskStreams: ReturnType<typeof useTaskStreams>;
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  closed: boolean;
  rowActions: ReturnType<typeof useRowActions>;
  stablePeople: Person[];
  mainTyping: PresenceViewer[];
  starters: { title: string; subtitle: string; role: AgentRole; prompt: string }[];
  enabledSkills: Skill[];
  feedRef: RefObject<HTMLDivElement | null>;
  following: boolean;
  setFollowing: Dispatch<SetStateAction<boolean>>;
};

type SpaceConversationProps = {
  spaceId: string;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  onOpenTask: (taskId: string) => void;
  loadingSpace: boolean;
  loadError: string | undefined;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  isThreadUnread: (m: Message) => boolean;
  firstUnreadMessageId: string | null;
  closed: boolean;
  stablePeople: Person[];
  mainTyping: PresenceViewer[];
  starters: { title: string; subtitle: string; role: AgentRole; prompt: string }[];
  enabledSkills: Skill[];
  feedRef: RefObject<HTMLDivElement | null>;
  following: boolean;
  setFollowing: Dispatch<SetStateAction<boolean>>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  modelPreference: ReturnType<typeof useModelPreference>;
  taskStreams: ReturnType<typeof useTaskStreams>;
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  rowActions: ReturnType<typeof useRowActions>;
};

function SpaceConversation({
  spaceId,
  me,
  modelsCatalog,
  onOpenTask,
  loadingSpace,
  loadError,
  scrollToBottom,
  roomLoading,
  isThreadUnread,
  firstUnreadMessageId,
  closed,
  stablePeople,
  mainTyping,
  starters,
  enabledSkills,
  feedRef,
  following,
  setFollowing,
  room,
  paging,
  modelPreference,
  taskStreams,
  roomMessaging,
  rowActions,
}: SpaceConversationProps) {
  const { loadOlder, loadNewer, jumpToLatest } = roomLoading;
  const { messages, files, approvals, streams, space } = room;
  const {
    olderCursor,
    olderCursorRef,
    newerCursor,
    newerCursorRef,
    loadingOlder,
    loadingNewer,
    loadingPage,
    pagingError,
    pendingLiveCount,
  } = paging;
  const { composerRef, highlightedMessageId, feedListRef } = modelPreference;
  const { taskStatusMap, taskDurations, startOf, mainStreams, pinnedByMessageId } = taskStreams;
  const { optimisticSends, runOptimisticSend, handleCancelTask } = roomMessaging;
  const {
    stableInspectCitation,
    stableOpenArtifact,
    stableOpenThread,
    stableOpenTask,
    stableCancelTask,
    stablePin,
    stableUnpin,
    stableShare,
    stableDiverge,
    stableLineage,
    stableApprovalDecided,
    stableQuestionAnswered,
    stableRerun,
  } = rowActions;

  return (
    <section ref={feedRef} className="feed" aria-label="Space conversation">
      {loadError && (
        <div className="alert-box" style={{ margin: "16px auto", maxWidth: 640 }}>
          {loadError}
        </div>
      )}

      {!loadingSpace &&
        !loadingPage &&
        !loadError &&
        messages.length === 0 &&
        mainStreams.length === 0 &&
        !optimisticSends.some((o) => o.spaceId === spaceId) &&
        space &&
        !closed && (
          <EmptyRoomLaunchpad
            space={space}
            composerRef={composerRef}
            starters={starters}
            enabledSkills={enabledSkills}
          />
        )}

      <div className="feed-inner">
        {loadingPage && messages.length === 0 && !loadError && (
          <div className="feed-page-edge">
            <Loader2 size={14} className="animate-spin" />
            <span>Loading conversation…</span>
          </div>
        )}

        {!loadingPage && messages.length > 0 && olderCursor === null && (
          <div className="feed-beginning" data-testid="conclave-feed-beginning">
            Beginning of the conversation
          </div>
        )}

        {olderCursor !== null && (
          <div className="feed-page-edge" data-testid="conclave-load-older">
            {loadingOlder ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>Loading older messages…</span>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => void loadOlder()}>
                Load older messages
              </Button>
            )}
          </div>
        )}

        {pagingError && (
          <PagingErrorNotice
            olderCursorRef={olderCursorRef}
            newerCursorRef={newerCursorRef}
            pagingError={pagingError}
            roomLoading={roomLoading}
          />
        )}

        <MessageFeedList
          ref={feedListRef}
          spaceId={spaceId}
          feedRef={feedRef}
          messages={messages}
          highlightedMessageId={highlightedMessageId}
          firstUnreadMessageId={firstUnreadMessageId}
          isThreadUnread={isThreadUnread}
          me={me}
          people={stablePeople}
          files={files}
          approvals={approvals}
          taskStatuses={taskStatusMap}
          taskDurations={taskDurations}
          drafts={streams}
          modelsCatalog={modelsCatalog}
          pinnedByMessageId={pinnedByMessageId}
          onNearTop={() => void loadOlder()}
          onNearBottom={() => void loadNewer()}
          onFollowChange={setFollowing}
          onInspectCitation={stableInspectCitation}
          onOpenArtifact={stableOpenArtifact}
          onOpenThread={stableOpenThread}
          onOpenTask={stableOpenTask}
          onCancelTask={stableCancelTask}
          onPin={closed ? undefined : stablePin}
          onUnpin={closed ? undefined : stableUnpin}
          onShare={stableShare}
          onDiverge={stableDiverge}
          onLineage={stableLineage}
          onApprovalDecided={stableApprovalDecided}
          onQuestionAnswered={stableQuestionAnswered}
          onRerun={closed ? undefined : stableRerun}
        />

        {newerCursor !== null && (
          <div className="feed-page-edge" data-testid="conclave-load-newer">
            {loadingNewer ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>Loading newer messages…</span>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => void loadNewer()}>
                Load newer messages
              </Button>
            )}
          </div>
        )}

        {newerCursor === null &&
          optimisticSends
            .filter((o) => !hasMatchingCanonicalMessage(o, messages))
            .map((opt) => (
              <PendingMessageRow
                key={opt.clientId}
                me={me}
                streams={streams}
                composerRef={composerRef}
                runOptimisticSend={runOptimisticSend}
                stablePeople={stablePeople}
                opt={opt}
              />
            ))}

        {newerCursor === null &&
          mainStreams.map((draft) => (
            <LiveStreamCard
              key={draft.task_id}
              draft={draft}
              files={files}
              startedAt={startOf(draft.task_id)}
              showSteps={!messages.some((m) => m.kind === "task" && m.task_id === draft.task_id)}
              onOpenTask={onOpenTask}
              onCancel={(tid) => void handleCancelTask(tid)}
            />
          ))}

        {newerCursor === null && mainTyping.length > 0 && (
          <div className="lbl" style={{ padding: "4px 6px" }}>
            {mainTyping.map((p) => p.display_name).join(", ")} {mainTyping.length === 1 ? "is" : "are"}{" "}
            typing…
          </div>
        )}

        {(newerCursor !== null || (!following && messages.length > 0)) && (
          <FeedJumpBar
            newerCursor={newerCursor}
            scrollToBottom={scrollToBottom}
            pendingLiveCount={pendingLiveCount}
            jumpToLatest={jumpToLatest}
            mainStreams={mainStreams}
          />
        )}
      </div>
    </section>
  );
}

function RoomFeedStage({
  spaceId,
  me,
  modelsCatalog,
  onOpenTask,
  room,
  paging,
  loadingSpace,
  loadError,
  modelPreference,
  scrollToBottom,
  roomLoading,
  isThreadUnread,
  firstUnreadMessageId,
  taskStreams,
  roomMessaging,
  closed,
  rowActions,
  stablePeople,
  mainTyping,
  starters,
  enabledSkills,
  feedRef,
  following,
  setFollowing,
}: RoomFeedStageProps) {
  const { messages, streams } = room;

  const { flashHighlight, feedListRef } = modelPreference;

  return (
    <div className="feed-stage">
      <SpaceConversation
        spaceId={spaceId}
        me={me}
        modelsCatalog={modelsCatalog}
        onOpenTask={onOpenTask}
        loadingSpace={loadingSpace}
        loadError={loadError}
        scrollToBottom={scrollToBottom}
        roomLoading={roomLoading}
        isThreadUnread={isThreadUnread}
        firstUnreadMessageId={firstUnreadMessageId}
        closed={closed}
        stablePeople={stablePeople}
        mainTyping={mainTyping}
        starters={starters}
        enabledSkills={enabledSkills}
        feedRef={feedRef}
        following={following}
        setFollowing={setFollowing}
        room={room}
        paging={paging}
        modelPreference={modelPreference}
        taskStreams={taskStreams}
        roomMessaging={roomMessaging}
        rowActions={rowActions}
      />
      <ChatTurnRail
        messages={messages}
        drafts={streams}
        people={stablePeople}
        feedRef={feedRef}
        feedListRef={feedListRef}
        onSelectTurn={(mid) => {
          feedListRef.current?.scrollToMessage(mid, { align: "top" });
          flashHighlight(mid);
        }}
      />
    </div>
  );
}

type RoomDocumentDrawerProps = {
  spaceId: string;
  onRefreshSpaces: () => void;
  room: ReturnType<typeof useRoomState>;
  lastSpaceIdRef: RefObject<string>;
  citationTarget: null;
  panels: ReturnType<typeof usePanelState>;
  modelPref: ThreadModelPref;
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  };
  shareMessage: Message | null;
  refreshSpaceData: (sid: string) => Promise<void>;
  liveReviewTick: number;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  returnToThread: () => void;
  closeArtifact: () => void;
  liveThreadRoot: Message | null;
};

function RoomDocumentDrawer({
  spaceId,
  onRefreshSpaces,
  room,
  lastSpaceIdRef,
  citationTarget,
  panels,
  modelPref,
  activeArtifact,
  shareMessage,
  refreshSpaceData,
  liveReviewTick,
  openArtifact,
  returnToThread,
  closeArtifact,
  liveThreadRoot,
}: RoomDocumentDrawerProps) {
  const { setFiles, filesRef, space } = room;
  const {
    proofTarget,
    lineageReq,
    setLineageReq,
    divergeMessage,
    inviteOpen,
    diffReq,
    setDiffReq,
    setArtifactFull,
    returnThreadRef,
    artifactDrawerRef,
  } = panels;

  return (
    <Suspense fallback={null}>
      <ArtifactDrawer
        ref={artifactDrawerRef}
        spaceId={spaceId}
        artifactId={activeArtifact.id}
        initialPage={activeArtifact.page}
        initialOrd={activeArtifact.ord}
        highlight={activeArtifact.highlight}
        initialFocusAnchor={activeArtifact.anchor}
        jump={activeArtifact.jump}
        initialCommentId={activeArtifact.commentId}
        initialReviewId={activeArtifact.reviewId}
        people={space?.people ?? []}
        modelPref={modelPref}
        liveRefreshTick={liveReviewTick}
        escapeDisabled={Boolean(
          diffReq ||
          lineageReq ||
          inviteOpen ||
          divergeMessage ||
          proofTarget ||
          citationTarget ||
          shareMessage ||
          liveThreadRoot,
        )}
        onClose={() => {
          closeArtifact();
          returnToThread();
        }}
        onSelectArtifact={(id) =>
          openArtifact(id, undefined, undefined, undefined, {
            confirmed: true,
            fromThread: returnThreadRef.current,
          })
        }
        onCompareVersions={({ leftId, rightId }) =>
          setDiffReq({ kind: "artifacts", spaceId, leftId, rightId })
        }
        onShowDiffResult={(result) => setDiffReq({ kind: "inline", result })}
        onRevised={() => {
          void refreshSpaceData(spaceId);
          onRefreshSpaces();
        }}
        onVersionSaved={() => {
          const sid = spaceId;
          void api.artifacts(sid).then((arts) => {
            if (lastSpaceIdRef.current === sid) {
              filesRef.current = arts;
              setFiles(arts);
            }
          });
        }}
        onLineage={(id) => setLineageReq({ artifactId: id })}
        onFullChange={setArtifactFull}
      />
    </Suspense>
  );
}

type RoomThreadPanelProps = {
  spaceId: string;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  onOpenTask: (taskId: string) => void;
  room: ReturnType<typeof useRoomState>;
  panels: ReturnType<typeof usePanelState>;
  modelPref: ThreadModelPref;
  liveRef: RefObject<LiveHandle | null>;
  refreshSpaceData: (sid: string) => Promise<void>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  liveMessageTick: number;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  taskStreams: ReturnType<typeof useTaskStreams>;
  liveThreadRoot: Message;
  handleCancelTask: (taskId: string) => Promise<void>;
  closed: boolean;
  rowActions: ReturnType<typeof useRowActions>;
  threadTyping: PresenceViewer[];
};

function RoomThreadPanel({
  spaceId,
  me,
  modelsCatalog,
  onOpenTask,
  room,
  panels,
  modelPref,
  liveRef,
  refreshSpaceData,
  markThreadSeen,
  liveMessageTick,
  openArtifact,
  taskStreams,
  liveThreadRoot,
  handleCancelTask,
  closed,
  rowActions,
  threadTyping,
}: RoomThreadPanelProps) {
  const { files, approvals, space } = room;
  const { setThreadRoot, focusThreadReplyId, setFocusThreadReplyId, setLineageReq } = panels;
  const { taskStatusMap, startOf, threadStreams, pinnedByMessageId } = taskStreams;
  const {
    openCitation,
    stablePin,
    stableUnpin,
    stableShare,
    stableLineage,
    stableApprovalDecided,
    stableQuestionAnswered,
  } = rowActions;

  return (
    <ProofActionsContext value={null}>
      <ProofActiveContext value={null}>
        <ProofInspectorContext value={null}>
          <SpaceThreadDrawer
            readOnly={closed}
            key={liveThreadRoot.message_id}
            spaceId={spaceId}
            me={me}
            spaceKind={space?.kind}
            spaceEpoch={space?.current_epoch}
            rootMessage={liveThreadRoot}
            focusMessageId={focusThreadReplyId}
            replyCountHint={liveThreadRoot.reply_count ?? 0}
            liveMessageTick={liveMessageTick}
            people={space?.people ?? []}
            files={files}
            approvals={approvals}
            taskStatuses={taskStatusMap}
            modelsCatalog={modelsCatalog}
            pinnedByMessageId={pinnedByMessageId}
            typingInThread={threadTyping}
            modelPref={modelPref}
            streams={threadStreams}
            startOf={startOf}
            onTypingChange={(t) => liveRef.current?.sendTyping(t, liveThreadRoot.message_id)}
            onClose={() => {
              setThreadRoot(null);
              setFocusThreadReplyId(null);
            }}
            onReplied={() => void refreshSpaceData(spaceId)}
            onThreadSeen={markThreadSeen}
            onOpenArtifact={(id) => openArtifact(id)}
            onInspectCitation={(t) => openCitation(t, { fromThread: liveThreadRoot })}
            onOpenTask={onOpenTask}
            onCancelTask={(tid) => void handleCancelTask(tid)}
            onPin={closed ? undefined : stablePin}
            onUnpin={closed ? undefined : stableUnpin}
            onShare={stableShare}
            onLineage={stableLineage}
            onTaskLineage={(tid) => setLineageReq({ taskId: tid })}
            onApprovalDecided={stableApprovalDecided}
            onQuestionAnswered={stableQuestionAnswered}
          />
        </ProofInspectorContext>
      </ProofActiveContext>
    </ProofActionsContext>
  );
}

type RoomAsideProps = {
  spaceId: string;
  focusNoteId: string | undefined;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  room: ReturnType<typeof useRoomState>;
  space: SpaceDetail;
  lastSpaceIdRef: RefObject<string>;
  panels: ReturnType<typeof usePanelState>;
  modelPreference: ReturnType<typeof useModelPreference>;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  openQuestions: Message[];
  mobileAsideOpen: boolean;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  roomActions: ReturnType<typeof useRoomActions>;
};

function RoomAside({
  spaceId,
  focusNoteId,
  onRefreshSpaces,
  onApprovalsChanged,
  onOpenTask,
  room,
  space,
  lastSpaceIdRef,
  panels,
  modelPreference,
  openArtifact,
  openQuestions,
  mobileAsideOpen,
  setMobileAsideOpen,
  roomActions,
}: RoomAsideProps) {
  const { handleUnpinMemory, handleRemoveScenario, handleUploadFromAside } = roomActions;

  const { files, memories, setMemories, approvals, setApprovals, tasks, bindings, setBindings, presence } =
    room;
  const { asideTab, setAsideTab, setInviteOpen, setDiffReq } = panels;
  const { composerRef, flashHighlight, feedListRef } = modelPreference;

  return (
    <SpaceAside
      space={space}
      files={files}
      memories={memories}
      focusNoteId={focusNoteId}
      tasks={tasks}
      approvals={approvals}
      questions={openQuestions}
      onShowMessage={(id) => {
        setMobileAsideOpen(false);
        flashHighlight(id);
        feedListRef.current?.scrollToMessage(id);
      }}
      presence={presence}
      bindings={bindings}
      mobileOpen={mobileAsideOpen}
      tab={asideTab}
      onTabChange={setAsideTab}
      onCloseMobile={() => setMobileAsideOpen(false)}
      onOpenArtifact={(id) => openArtifact(id)}
      onCompareFiles={(leftId, rightId) => setDiffReq({ kind: "files", spaceId, leftId, rightId })}
      onAttachArtifactToSandbox={(a) => composerRef.current?.stageArtifactForSandbox(a)}
      onOpenTask={onOpenTask}
      onUploadFiles={(fl) => void handleUploadFromAside(fl)}
      onOpenInvite={() => setInviteOpen(true)}
      onMemoriesChanged={() => {
        const sid = spaceId;
        const ep = getCacheEpoch();
        void api.memories(sid).then((m) => {
          if (lastSpaceIdRef.current !== sid) return;
          setMemories(m);
          setCachedSpace(sid, { memories: m }, ep);
        });
      }}
      onDeleteMemory={handleUnpinMemory}
      onRemoveScenario={handleRemoveScenario}
      onBindingsChanged={() => {
        const sid = spaceId;
        void api.channelBindings(sid).then((b) => {
          if (lastSpaceIdRef.current === sid) setBindings(b);
        });
      }}
      onApprovalsChanged={() => {
        const sid = spaceId;
        void api.approvals().then((a) => {
          if (lastSpaceIdRef.current !== sid) return;
          setApprovals(a.filter((x) => !x.space_id || x.space_id === sid));
        });
        (onApprovalsChanged ?? onRefreshSpaces)();
      }}
    />
  );
}

type UseRoomLoadingOptions = {
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loading: ReturnType<typeof useLoadingState>;
  cancelPendingSendRefresh: (taskId: string) => void;
  panels: ReturnType<typeof usePanelState>;
  flashHighlight: (messageId: string) => void;
  feedListRef: RefObject<MessageFeedHandle | null>;
};

function useRoomLoading({
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  callbacksRef,
  room,
  paging,
  loading,
  cancelPendingSendRefresh,
  panels,
  flashHighlight,
  feedListRef,
}: UseRoomLoadingOptions) {
  const { setMessages } = room;
  const { lastSpaceIdRef } = loading;
  const { setFocusNotice } = panels;

  const { loadSecondaryData, refreshTasks } = useSecondaryData({
    room,
    lastSpaceIdRef,
  });
  const { activeArtifact, setActiveArtifact } = useActiveArtifact({
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
  });

  const { shareMessage, setShareMessage, loadSpaceInitial } = useInitialLoad({
    callbacksRef,
    room,
    paging,
    flashHighlight,
    feedListRef,
    loading,
    loadSecondaryData,
    setActiveArtifact,
    panels,
  });
  const { refreshSpaceData, scheduleSendFallbackRefresh } = useSpaceRefresh({
    callbacksRef,
    room,
    paging,
    loading,
    cancelPendingSendRefresh,
    loadSecondaryData,
  });
  const loadOlder = useOlderMessages({
    callbacksRef,
    setMessages,
    paging,
    feedListRef,
    lastSpaceIdRef,
  });
  const { loadNewer, handledFocusRef, jumpToLatest } = useNewerMessages({
    callbacksRef,
    setMessages,
    paging,
    feedListRef,
    lastSpaceIdRef,
    setFocusNotice,
  });
  return {
    refreshTasks,
    activeArtifact,
    setActiveArtifact,
    shareMessage,
    setShareMessage,
    loadSpaceInitial,
    refreshSpaceData,
    scheduleSendFallbackRefresh,
    loadOlder,
    loadNewer,
    handledFocusRef,
    jumpToLatest,
  };
}

type UseRoomPanelClosingOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  me: string;
  onArtifactRouteChange:
    | ((
        artifactId: string | undefined,
        page?: number | null,
        highlight?: string | null,
        opts?: { confirmed?: boolean },
      ) => void)
    | undefined;
  focusMessageIdRef: RefObject<string | undefined>;
  marks: ReturnType<typeof useUnreadMarks>;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loading: ReturnType<typeof useLoadingState>;
  cancelPendingSendRefresh: (taskId: string) => void;
  clearAllPendingSendRefreshes: () => void;
  panels: ReturnType<typeof usePanelState>;
  liveRef: RefObject<LiveHandle | null>;
  setHighlightedMessageId: Dispatch<SetStateAction<string | null>>;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  setLiveReviewTick: Dispatch<SetStateAction<number>>;
  setLiveMessageTick: Dispatch<SetStateAction<number>>;
};

function useRoomPanelClosing({
  spaceId,
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  me,
  onArtifactRouteChange,
  focusMessageIdRef,
  marks,
  callbacksRef,
  room,
  paging,
  loading,
  cancelPendingSendRefresh,
  clearAllPendingSendRefreshes,
  panels,
  liveRef,
  setHighlightedMessageId,
  scrollToBottom,
  roomLoading,
  setLiveReviewTick,
  setLiveMessageTick,
}: UseRoomPanelClosingOptions) {
  const { setThreadRoot, setCitationTarget, setProofTarget, returnThreadRef, proofReturnFocusRef } = panels;
  const { activeArtifact, setActiveArtifact } = roomLoading;

  const returnToThread = useCallback(() => {
    const thread = returnThreadRef.current;
    returnThreadRef.current = null;
    if (thread) setThreadRoot(thread);
  }, []);
  const closeArtifact = () => {
    setActiveArtifact(null);
    onArtifactRouteChange?.(undefined, undefined, undefined, { confirmed: true });
  };
  const activeArtifactRef = useRef(activeArtifact);
  activeArtifactRef.current = activeArtifact;
  const initialArtifactIdRef = useRef(initialArtifactId);
  initialArtifactIdRef.current = initialArtifactId;
  const closeArtifactRef = useRef(closeArtifact);
  closeArtifactRef.current = closeArtifact;
  const closeProof = useCallback(() => {
    setProofTarget(null);
    const prev = proofReturnFocusRef.current;
    proofReturnFocusRef.current = null;
    if (prev && prev.isConnected) {
      window.requestAnimationFrame(() => prev.focus({ preventScroll: true }));
    }
  }, []);
  const closeCitation = useCallback(() => {
    setCitationTarget(null);
    returnToThread();
  }, [returnToThread]);
  useRoomSession({
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    me,
    focusMessageIdRef,
    marks,
    callbacksRef,
    room,
    paging,
    loading,
    cancelPendingSendRefresh,
    clearAllPendingSendRefreshes,
    panels,
    liveRef,
    setHighlightedMessageId,
    scrollToBottom,
    roomLoading,
    setLiveReviewTick,
    setLiveMessageTick,
    activeArtifactRef,
    closeArtifactRef,
  });
  return {
    returnToThread,
    closeArtifact,
    activeArtifactRef,
    initialArtifactIdRef,
    closeArtifactRef,
    closeProof,
    closeCitation,
  };
}

type UseRoomActionsOptions = {
  spaceId: string;
  pendingPrompt: { id: number; text: string; skill?: Skill; send?: boolean } | null | undefined;
  me: string;
  onRefreshSpaces: () => void;
  onSelectSpace: (spaceId: string) => void;
  onLeftSpace: () => void;
  canModelPicker: boolean;
  canSandboxPython: boolean;
  canVerification: boolean;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  newerCursorRef: RefObject<string | null>;
  lastSpaceIdRef: RefObject<string>;
  spaceFetchSeqRef: RefObject<number>;
  panels: ReturnType<typeof usePanelState>;
  modelPref: ThreadModelPref;
  liveRef: RefObject<LiveHandle | null>;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  closeArtifactRef: RefObject<() => void>;
  mainStreams: StreamDraft[];
  pinnedByMessageId: Map<string, RoomMemory>;
};

function useRoomActions({
  spaceId,
  pendingPrompt,
  me,
  onRefreshSpaces,
  onSelectSpace,
  onLeftSpace,
  canModelPicker,
  canSandboxPython,
  canVerification,
  callbacksRef,
  room,
  newerCursorRef,
  lastSpaceIdRef,
  spaceFetchSeqRef,
  panels,
  modelPref,
  liveRef,
  scrollToBottom,
  roomLoading,
  activeArtifactRef,
  closeArtifactRef,
  mainStreams,
  pinnedByMessageId,
}: UseRoomActionsOptions) {
  const { tasks, space, setSpace } = room;
  const { setRenaming, setArtifactFull } = panels;
  const { refreshTasks, activeArtifact, refreshSpaceData, scheduleSendFallbackRefresh, jumpToLatest } =
    roomLoading;

  const activeTaskId = useMemo(() => activeRoomRun(mainStreams, tasks, me), [mainStreams, tasks, me]);

  useEffect(() => {
    if (!activeArtifact) setArtifactFull(false);
  }, [activeArtifact]);
  const roomMessaging = useRoomMessaging({
    spaceId,
    pendingPrompt,
    me,
    onRefreshSpaces,
    onSelectSpace,
    canModelPicker,
    canSandboxPython,
    canVerification,
    callbacksRef,
    room,
    newerCursorRef,
    lastSpaceIdRef,
    modelPref,
    liveRef,
    scrollToBottom,
    refreshTasks,
    refreshSpaceData,
    scheduleSendFallbackRefresh,
    jumpToLatest,
    pinnedByMessageId,
    activeTaskId,
  });
  const { handleCancelTask, handleUnpinMemory } = roomMessaging;
  const handleRemoveScenario = async (artifact: Artifact) => {
    if (
      await removeScenarioFromRoom({
        spaceId,
        room,
        lastSpaceIdRef,
        activeArtifactRef,
        closeArtifactRef,
        artifact,
      })
    )
      return;
  };
  const { openDiverge, submitDiverge, uploading, handleUploadFromAside } = useDiverge({
    spaceId,
    onRefreshSpaces,
    onSelectSpace,
    modelPref,
    refreshSpaceData,
    panels,
  });
  const closed = Boolean(space?.closed_at);
  const roomContext = useMemo(() => ({ spaceId, me, closed }), [spaceId, me, closed]);
  const roomLifecycle = useRoomLifecycle({
    spaceId,
    onRefreshSpaces,
    onLeftSpace,
    space,
    setSpace,
    spaceFetchSeqRef,
    refreshSpaceData,
    setRenaming,
  });
  return {
    activeTaskId,
    roomMessaging,
    handleCancelTask,
    handleUnpinMemory,
    handleRemoveScenario,
    openDiverge,
    submitDiverge,
    uploading,
    handleUploadFromAside,
    closed,
    roomContext,
    roomLifecycle,
  };
}

export const SpaceView = forwardRef<SpaceViewHandle, SpaceViewProps>(function SpaceView(
  {
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    focusMessageId,
    focusNoteId,
    pendingPrompt,
    onConsumedPrompt,
    me,
    allSpaces,
    modelsCatalog,
    roomUnread,
    hasUnreadOtherRooms = false,
    notificationCount = 0,
    unreadCap = 100,
    onOpenMobileNav,
    onOpenNotifications,
    onMarkRoomRead,
    onMarkRoomUnread,
    onToggleRoomMute,
    onMarkThreadRead,
    onRefreshSpaces,
    onApprovalsChanged,
    onSelectSpace,
    onArtifactRouteChange,
    onClearFocusMessage,
    onOpenTask,
    onLeftSpace,
    onAuthExpired,
    onSpaceMissing,
  },
  ref,
) {
  const canModelPicker = useFeature("model_picker");
  const canSandboxPython = useFeature("sandbox_python");
  const canVerification = useFeature("verification");
  const focusMessageIdRef = useRef<string | undefined>(focusMessageId);
  focusMessageIdRef.current = focusMessageId;
  const marks = useUnreadMarks(roomUnread);
  const { manualUnreadRef } = marks;

  const { tabVisible, callbacksRef } = useTabVisible({
    onConsumedPrompt,
    onRefreshSpaces,
    onClearFocusMessage,
    onAuthExpired,
    onSpaceMissing,
  });
  const initialCache = focusMessageId ? undefined : getCachedSpace(spaceId);
  const room = useRoomState(initialCache);
  const {
    messages,
    setMessages,
    messagesRef,
    memories,
    space,
    spaceEpochRef,
    memoriesLoaded,
    skills,
    typing,
  } = room;

  const paging = usePagingState(initialCache);
  const { olderCursor, newerCursor, newerCursorRef } = paging;

  const loading = useLoadingState(initialCache);
  const { sendFallbackTimersRef, lastSpaceIdRef, loadingSpace, loadError, spaceFetchSeqRef } = loading;

  const cancelPendingSendRefresh = useCallback((taskId: string) => {
    const t = sendFallbackTimersRef.current.get(taskId);
    if (t !== undefined) {
      window.clearTimeout(t);
      sendFallbackTimersRef.current.delete(taskId);
    }
  }, []);
  const clearAllPendingSendRefreshes = useCallback(() => {
    for (const t of sendFallbackTimersRef.current.values()) window.clearTimeout(t);
    sendFallbackTimersRef.current.clear();
  }, []);

  const panels = usePanelState();
  const {
    setAsideTab,
    threadRoot,
    setThreadRoot,
    focusNotice,
    setFocusNotice,
    setFocusThreadReplyId,
    citationTarget,
    setCitationTarget,
    proofTarget,
    setProofTarget,
    lineageReq,
    setLineageReq,
    divergeMessage,
    inviteOpen,
    setInviteOpen,
    diffReq,
    setDiffReq,
    artifactFull,
    returnThreadRef,
    citationSeqRef,
  } = panels;

  useEffect(() => {
    setAsideTab("overview");
  }, [spaceId]);

  useEffect(() => {
    spaceEpochRef.current = space?.current_epoch ?? null;
  }, [space?.current_epoch]);
  const modelPreference = useModelPreference({
    spaceId,
    pendingPrompt,
    me,
    modelsCatalog,
    ref,
    callbacksRef,
  });
  const {
    modelPref,
    composerRef,
    liveRef,
    setHighlightedMessageId,
    flashHighlight,
    feedListRef,
    scrollToBottom,
  } = modelPreference;

  const roomLoading = useRoomLoading({
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    callbacksRef,
    room,
    paging,
    loading,
    cancelPendingSendRefresh,
    panels,
    flashHighlight,
    feedListRef,
  });
  const {
    activeArtifact,
    setActiveArtifact,
    shareMessage,
    setShareMessage,
    refreshSpaceData,
    handledFocusRef,
  } = roomLoading;
  const { markThreadSeen, isThreadUnread } = useThreadReadMarks(spaceId, me, onMarkThreadRead, threadRoot);

  const [liveReviewTick, setLiveReviewTick] = useState(0);
  const [liveMessageTick, setLiveMessageTick] = useState(0);

  const openArtifact = (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => {
    const nextPage = page ?? null;
    const nextHighlight = highlight ?? null;
    const nextOrd = ord ?? null;
    const sameTarget =
      Boolean(activeArtifact) &&
      activeArtifact!.id === id &&
      (activeArtifact!.page ?? null) === nextPage &&
      (activeArtifact!.highlight ?? null) === nextHighlight &&
      (activeArtifact!.ord ?? null) === nextOrd &&
      JSON.stringify(activeArtifact!.anchor ?? null) === JSON.stringify(opts?.anchor ?? null);
    if (sameTarget && !nextHighlight && !opts?.anchor) {
      if (!opts?.confirmed && !closeEvidencePanel()) return;
      return;
    }
    const show = () => {
      citationSeqRef.current++;
      closeEvidencePanel({ force: true });
      setCitationTarget(null);
      setProofTarget(null);
      setShareMessage(null);
      setThreadRoot(null);
      setFocusThreadReplyId(null);
      setMobileAsideOpen(false);
      returnThreadRef.current = opts?.fromThread ?? null;
      setActiveArtifact((prev) => ({
        id,
        page: nextPage,
        ord: nextOrd,
        highlight: nextHighlight,
        anchor: opts?.anchor ?? null,
        jump: (prev?.jump ?? 0) + 1,
      }));
      onArtifactRouteChange?.(id, nextPage, nextHighlight, { confirmed: true });
    };
    if (opts?.confirmed) show();
    else ifDiscardable(show);
  };

  const roomPanelClosing = useRoomPanelClosing({
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    me,
    onArtifactRouteChange,
    focusMessageIdRef,
    marks,
    callbacksRef,
    room,
    paging,
    loading,
    cancelPendingSendRefresh,
    clearAllPendingSendRefreshes,
    panels,
    liveRef,
    setHighlightedMessageId,
    scrollToBottom,
    roomLoading,
    setLiveReviewTick,
    setLiveMessageTick,
  });
  const {
    returnToThread,
    closeArtifact,
    activeArtifactRef,
    initialArtifactIdRef,
    closeArtifactRef,
    closeProof,
    closeCitation,
  } = roomPanelClosing;
  const { openQuestions, firstUnreadMessageId } = useOpenQuestions({
    spaceId,
    me,
    roomUnread,
    onMarkRoomRead,
    tabVisible,
    messages,
    olderCursor,
    newerCursor,
    space,
    marks,
  });
  const roomFocus = useRoomFocus({
    spaceId,
    focusMessageId,
    focusNoteId,
    callbacksRef,
    setMessages,
    messagesRef,
    paging,
    flashHighlight,
    feedListRef,
    lastSpaceIdRef,
    setActiveArtifact,
    panels,
    setShareMessage,
    handledFocusRef,
    markThreadSeen,
  });
  const { mobileAsideOpen, setMobileAsideOpen, asideOpen } = roomFocus;
  const focusNoteMissing =
    Boolean(focusNoteId) && memoriesLoaded && !memories.some((m) => m.memory_id === focusNoteId);
  useEffect(() => {
    if (focusNoteMissing) setFocusNotice("That pinned note is not available.");
  }, [spaceId, focusNoteId, focusNoteMissing]);
  useRoomWindowEvents({
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    panels,
    composerRef,
    roomLoading,
    roomPanelClosing,
    mobileAsideOpen,
    setMobileAsideOpen,
  });
  const taskStreams = useTaskStreams({ room, threadRoot });
  const { mainStreams, liveThreadRoot, pinnedByMessageId } = taskStreams;
  const roomActions = useRoomActions({
    spaceId,
    pendingPrompt,
    me,
    onRefreshSpaces,
    onSelectSpace,
    onLeftSpace,
    canModelPicker,
    canSandboxPython,
    canVerification,
    callbacksRef,
    room,
    newerCursorRef,
    lastSpaceIdRef,
    spaceFetchSeqRef,
    panels,
    modelPref,
    liveRef,
    scrollToBottom,
    roomLoading,
    activeArtifactRef,
    closeArtifactRef,
    mainStreams,
    pinnedByMessageId,
  });
  const { roomMessaging, handleCancelTask, openDiverge, submitDiverge, closed, roomContext, roomLifecycle } =
    roomActions;
  const { closing, reopenRoom } = roomLifecycle;

  const rowActions = useRowActions({
    spaceId,
    initialArtifactId,
    onRefreshSpaces,
    onApprovalsChanged,
    onOpenTask,
    room,
    lastSpaceIdRef,
    panels,
    activeArtifact,
    setShareMessage,
    markThreadSeen,
    openArtifact,
    closeArtifact,
    activeArtifactRef,
    initialArtifactIdRef,
    closeArtifactRef,
    closeProof,
    setMobileAsideOpen,
    roomMessaging,
    openDiverge,
  });
  const { proofActionsApi, liveProofTarget, openCitation } = rowActions;
  const stablePeople = useMemo(() => space?.people ?? [], [space?.people]);
  const mainTyping = useMemo(() => typing.filter((p) => !p.thread_root_id), [typing]);
  const threadTyping = useMemo(
    () => (liveThreadRoot ? typing.filter((p) => p.thread_root_id === liveThreadRoot.message_id) : []),
    [typing, liveThreadRoot],
  );
  const kindIcon =
    space?.kind === "personal" ? (
      <User size={15} className="text-muted-foreground" />
    ) : space?.kind === "division" ? (
      <Hash size={15} className="text-muted-foreground" />
    ) : (
      <Lock size={15} className="text-muted-foreground" />
    );
  const starters = STARTERS[space?.kind ?? "personal"];
  const enabledSkills = skills.filter((s) => s.enabled).slice(0, 5);
  const hasCustomRightDrawer = Boolean(
    proofTarget || citationTarget || activeArtifact || shareMessage || threadRoot,
  );
  const [dragOver, setDragOver] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);

  return (
    <SpaceContext value={roomContext}>
      <ProofActionsContext value={proofActionsApi}>
        <ProofActiveContext value={liveProofTarget}>
          <div
            className={cn("space-shell", dragOver && "is-dragover")}
            onDragOver={(e) => {
              e.preventDefault();
              if (!dragOver && !closed) setDragOver(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node)) return;
              setDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.length) {
                composerRef.current?.stageFiles(e.dataTransfer.files);
              }
            }}
          >
            {dragOver && (
              <div className="drop-scrim">
                <div className="drop-scrim-card">
                  <Upload size={24} className="text-blue-500" />
                  <strong>Drop files to attach &amp; index in this space</strong>
                  <span className="lbl">PDF, DOCX, XLSX, PPTX, CSV, Markdown, images</span>
                </div>
              </div>
            )}

            <main className="space-main drop-host" inert={artifactFull || undefined}>
              <RoomHeader
                spaceId={spaceId}
                me={me}
                roomUnread={roomUnread}
                hasUnreadOtherRooms={hasUnreadOtherRooms}
                notificationCount={notificationCount}
                unreadCap={unreadCap}
                onOpenMobileNav={onOpenMobileNav}
                onOpenNotifications={onOpenNotifications}
                onMarkRoomUnread={onMarkRoomUnread}
                onToggleRoomMute={onToggleRoomMute}
                onOpenTask={onOpenTask}
                manualUnreadRef={manualUnreadRef}
                room={room}
                loadingSpace={loadingSpace}
                panels={panels}
                activeArtifact={activeArtifact}
                setShareMessage={setShareMessage}
                closeArtifact={closeArtifact}
                roomFocus={roomFocus}
                mainStreams={mainStreams}
                roomActions={roomActions}
                kindIcon={kindIcon}
                hasCustomRightDrawer={hasCustomRightDrawer}
              />

              {focusNotice && (
                <div className="feed-notice-bar" role="status" data-testid="conclave-focus-notice">
                  <span>{focusNotice}</span>
                  <button
                    type="button"
                    className="icon-tiny"
                    aria-label="Dismiss notice"
                    onClick={() => setFocusNotice(null)}
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              <RoomFeedStage
                spaceId={spaceId}
                me={me}
                modelsCatalog={modelsCatalog}
                onOpenTask={onOpenTask}
                room={room}
                paging={paging}
                loadingSpace={loadingSpace}
                loadError={loadError}
                modelPreference={modelPreference}
                scrollToBottom={scrollToBottom}
                roomLoading={roomLoading}
                isThreadUnread={isThreadUnread}
                firstUnreadMessageId={firstUnreadMessageId}
                taskStreams={taskStreams}
                roomMessaging={roomMessaging}
                closed={closed}
                rowActions={rowActions}
                stablePeople={stablePeople}
                mainTyping={mainTyping}
                starters={starters}
                enabledSkills={enabledSkills}
                feedRef={feedRef}
                following={following}
                setFollowing={setFollowing}
              />

              {space && closed ? (
                <ClosedBar space={space} busy={closing} onReopen={() => void reopenRoom()} />
              ) : (
                <RoomComposer
                  spaceId={spaceId}
                  me={me}
                  modelsCatalog={modelsCatalog}
                  room={room}
                  modelPreference={modelPreference}
                  lastSpaceIdRef={lastSpaceIdRef}
                  roomActions={roomActions}
                />
              )}
            </main>

            {(mobileAsideOpen ||
              Boolean(proofTarget || citationTarget || shareMessage || liveThreadRoot)) && (
              <div
                className="mobile-nav-scrim show-mobile-only"
                aria-hidden="true"
                onClick={() => {
                  setMobileAsideOpen(false);
                  setProofTarget(null);
                  setCitationTarget(null);
                  setShareMessage(null);
                  setThreadRoot(null);
                }}
              />
            )}

            {liveProofTarget ? (
              <ProofDrawer
                target={liveProofTarget}
                onClose={closeProof}
                onSelectClaim={proofActionsApi.selectProofClaim}
                onOpenArtifact={(id, opts) =>
                  openArtifact(id, opts?.page ?? null, opts?.highlight ?? null, opts?.ord ?? null)
                }
              />
            ) : citationTarget ? (
              <RoomCitationDrawer
                citationTarget={citationTarget}
                panels={panels}
                openArtifact={openArtifact}
                closeCitation={closeCitation}
              />
            ) : activeArtifact ? (
              <RoomDocumentDrawer
                spaceId={spaceId}
                onRefreshSpaces={onRefreshSpaces}
                room={room}
                lastSpaceIdRef={lastSpaceIdRef}
                citationTarget={citationTarget}
                panels={panels}
                modelPref={modelPref}
                activeArtifact={activeArtifact}
                shareMessage={shareMessage}
                refreshSpaceData={refreshSpaceData}
                liveReviewTick={liveReviewTick}
                openArtifact={openArtifact}
                returnToThread={returnToThread}
                closeArtifact={closeArtifact}
                liveThreadRoot={liveThreadRoot}
              />
            ) : shareMessage ? (
              <SpaceShareDrawer
                message={shareMessage}
                currentSpaceId={spaceId}
                allSpaces={allSpaces}
                onClose={() => setShareMessage(null)}
                onShared={() => {
                  onRefreshSpaces();
                }}
              />
            ) : liveThreadRoot ? (
              <RoomThreadPanel
                spaceId={spaceId}
                me={me}
                modelsCatalog={modelsCatalog}
                onOpenTask={onOpenTask}
                room={room}
                panels={panels}
                modelPref={modelPref}
                liveRef={liveRef}
                refreshSpaceData={refreshSpaceData}
                markThreadSeen={markThreadSeen}
                liveMessageTick={liveMessageTick}
                openArtifact={openArtifact}
                taskStreams={taskStreams}
                liveThreadRoot={liveThreadRoot}
                handleCancelTask={handleCancelTask}
                closed={closed}
                rowActions={rowActions}
                threadTyping={threadTyping}
              />
            ) : space && (asideOpen || mobileAsideOpen) ? (
              <RoomAside
                spaceId={spaceId}
                focusNoteId={focusNoteId}
                onRefreshSpaces={onRefreshSpaces}
                onApprovalsChanged={onApprovalsChanged}
                onOpenTask={onOpenTask}
                room={room}
                space={space}
                lastSpaceIdRef={lastSpaceIdRef}
                panels={panels}
                modelPreference={modelPreference}
                openArtifact={openArtifact}
                openQuestions={openQuestions}
                mobileAsideOpen={mobileAsideOpen}
                setMobileAsideOpen={setMobileAsideOpen}
                roomActions={roomActions}
              />
            ) : null}

            {divergeMessage && (
              <DivergeDialog
                space={space}
                divergeMessage={divergeMessage}
                panels={panels}
                submitDiverge={submitDiverge}
              />
            )}
            {inviteOpen && space && (
              <SpaceInviteModal
                space={space}
                onClose={() => setInviteOpen(false)}
                onInvited={() => {
                  void refreshSpaceData(spaceId);
                  onRefreshSpaces();
                }}
              />
            )}

            {diffReq && (
              <RoomDiffDrawer
                diffReq={diffReq}
                setDiffReq={setDiffReq}
                openArtifact={openArtifact}
                openCitation={openCitation}
              />
            )}

            {lineageReq && (
              <Suspense fallback={null}>
                <LineageModal
                  messageId={lineageReq.messageId}
                  artifactId={lineageReq.artifactId}
                  taskId={lineageReq.taskId}
                  onClose={() => setLineageReq(null)}
                />
              </Suspense>
            )}
          </div>
        </ProofActiveContext>
      </ProofActionsContext>
    </SpaceContext>
  );
});

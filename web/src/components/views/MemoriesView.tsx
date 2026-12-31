import {
  AlertTriangle,
  ArrowUpRight,
  Brain,
  Check,
  Clock,
  Eye,
  Pencil,
  Plus,
  Search,
  Share2,
  Shield,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { api, type Person, type Space } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import {
  isTitleDerivedFromBody,
  memoriesApi,
  memoryScopeMeta,
  type GovernedMemory,
  type MemoryAuthority,
  type MemoryChangeRequest,
  type MemoryDetail,
  type MemoryKind,
  type MemoryShare,
} from "@/lib/memories";
import type { AppRoute } from "@/lib/router";
import { dateTime } from "@/lib/utils";
import { Page, Tabs } from "../ui/Page";
import { Badge, Button, Input } from "../ui/primitives";

type MemoriesTab = "personal" | "shared" | "space" | "division" | "candidates" | "requests";
type PersonalScopeFilter = "all" | "personal" | "session";

type MemoriesViewProps = {
  me: Person;
  spaces: Space[];
  initialTab?: string;
  focusMemoryId?: string;
  navigate: (route: AppRoute) => void;
};

const VALID_TABS = new Set<MemoriesTab>([
  "personal",
  "shared",
  "space",
  "division",
  "candidates",
  "requests",
]);

function useMemoryLibrary(query: string): {
  memories: GovernedMemory[];
  shares: { incoming: MemoryShare[]; outgoing: MemoryShare[] };
  requests: MemoryChangeRequest[];
  autoEnabled: boolean;
  loading: boolean;
  editAuthority: MemoryAuthority;
  setEditAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  loadAll: () => Promise<void>;
} {
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQuery(trimmed), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const [memories, setMemories] = useState<GovernedMemory[]>([]);
  const [shares, setShares] = useState<{ incoming: MemoryShare[]; outgoing: MemoryShare[] }>({
    incoming: [],
    outgoing: [],
  });
  const [requests, setRequests] = useState<MemoryChangeRequest[]>([]);
  const loadSeqRef = useRef(0);
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [editAuthority, setEditAuthority] = useState<MemoryAuthority>("directive");
  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const [memRes, candRes, shRes, reqRes] = await Promise.all([
        memoriesApi.list({ status: "active", q: debouncedQuery || undefined, limit: 200 }),
        memoriesApi.list({ status: "candidate", q: debouncedQuery || undefined, limit: 100 }),
        memoriesApi.listShares(),
        memoriesApi.listChangeRequests(),
      ]);
      if (loadSeqRef.current !== seq) return;
      const combined = new Map<string, GovernedMemory>();
      for (const m of memRes.memories) combined.set(m.memory_id, m);
      for (const m of candRes.memories) combined.set(m.memory_id, m);
      setMemories([...combined.values()]);
      setAutoEnabled(memRes.autonomous_memory_enabled);
      setShares(shRes);
      setRequests(reqRes);
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      toast.error((err as Error).message || "Could not load memories");
    } finally {
      if (loadSeqRef.current === seq) setLoading(false);
    }
  }, [debouncedQuery]);
  useEffect(() => {
    void loadAll();
  }, [loadAll]);
  return { memories, shares, requests, autoEnabled, loading, editAuthority, setEditAuthority, loadAll };
}

function useMemorySelection(
  initialTab: string | undefined,
  focusMemoryId: string | undefined,
  setTab: Dispatch<SetStateAction<MemoriesTab>>,
) {
  useEffect(() => {
    if (initialTab && VALID_TABS.has(initialTab as MemoriesTab)) {
      setTab(initialTab as MemoriesTab);
    }
  }, [initialTab]);
  const [selectedId, setSelectedId] = useState<string | null>(focusMemoryId ?? null);
  useEffect(() => {
    if (focusMemoryId) setSelectedId(focusMemoryId);
  }, [focusMemoryId]);
  const [divisions, setDivisions] = useState<Array<{ division_id: string; display_name: string }>>([]);
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    void api
      .divisions?.()
      .then((d) => setDivisions(d ?? []))
      .catch(() => undefined);
    void api
      .people?.()
      .then((p) => setPeople(p ?? []))
      .catch(() => undefined);
  }, []);
  return { selectedId, setSelectedId, divisions, people };
}

function useVisibleMemories(
  memories: GovernedMemory[],
  requests: MemoryChangeRequest[],
  tab: MemoriesTab,
): {
  personalMemories: GovernedMemory[];
  personalOnlyCount: number;
  sessionOnlyCount: number;
  spaceMemories: GovernedMemory[];
  divisionMemories: GovernedMemory[];
  candidateMemories: GovernedMemory[];
  pendingRequests: MemoryChangeRequest[];
  scopeFilter: PersonalScopeFilter;
  setScopeFilter: Dispatch<SetStateAction<PersonalScopeFilter>>;
  visibleMemories: GovernedMemory[];
} {
  const personalMemories = useMemo(
    () =>
      memories.filter(
        (m) =>
          m.status === "active" &&
          (m.effective_scope === "personal" || m.scope === "personal" || m.scope === "session"),
      ),
    [memories],
  );
  const personalOnlyCount = useMemo(
    () => personalMemories.filter((m) => (m.effective_scope || m.scope) === "personal").length,
    [personalMemories],
  );
  const sessionOnlyCount = useMemo(
    () => personalMemories.filter((m) => (m.effective_scope || m.scope) === "session").length,
    [personalMemories],
  );
  const spaceMemories = useMemo(
    () =>
      memories.filter((m) => m.status === "active" && (m.effective_scope === "space" || m.scope === "space")),
    [memories],
  );
  const divisionMemories = useMemo(
    () =>
      memories.filter(
        (m) => m.status === "active" && (m.effective_scope === "division" || m.scope === "division"),
      ),
    [memories],
  );
  const candidateMemories = useMemo(
    () =>
      memories
        .filter((m) => m.status === "candidate")
        .sort(
          (a, b) =>
            Number(b.graduation_ready) - Number(a.graduation_ready) ||
            b.distinct_sessions - a.distinct_sessions,
        ),
    [memories],
  );
  const pendingRequests = useMemo(() => requests.filter((r) => r.status === "pending"), [requests]);
  const [scopeFilter, setScopeFilter] = useState<PersonalScopeFilter>("all");
  const visibleMemories = useMemo(() => {
    if (tab === "personal") {
      if (scopeFilter === "personal") {
        return personalMemories.filter((m) => (m.effective_scope || m.scope) === "personal");
      }
      if (scopeFilter === "session") {
        return personalMemories.filter((m) => (m.effective_scope || m.scope) === "session");
      }
      return personalMemories;
    }
    if (tab === "space") return spaceMemories;
    if (tab === "division") return divisionMemories;
    if (tab === "candidates") return candidateMemories;
    return [];
  }, [tab, scopeFilter, personalMemories, spaceMemories, divisionMemories, candidateMemories]);
  return {
    personalMemories,
    personalOnlyCount,
    sessionOnlyCount,
    spaceMemories,
    divisionMemories,
    candidateMemories,
    pendingRequests,
    scopeFilter,
    setScopeFilter,
    visibleMemories,
  };
}

type UseNewMemoryFormOptions = {
  loadAll: () => Promise<void>;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  setCreating: Dispatch<SetStateAction<boolean>>;
  newTitle: string;
  setNewTitle: Dispatch<SetStateAction<string>>;
  newBody: string;
  setNewBody: Dispatch<SetStateAction<string>>;
  newKind: MemoryKind;
  newAuthority: MemoryAuthority;
};

function useNewMemoryForm({
  loadAll,
  setSelectedId,
  setCreating,
  newTitle,
  setNewTitle,
  newBody,
  setNewBody,
  newKind,
  newAuthority,
}: UseNewMemoryFormOptions) {
  const [newSubjectKey, setNewSubjectKey] = useState("");
  const [newKeywords, setNewKeywords] = useState("");
  const [newOptIn, setNewOptIn] = useState(false);
  const [savingNew, setSavingNew] = useState(false);
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBody.trim() || savingNew) return;
    setSavingNew(true);
    try {
      const kws = newKeywords
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await memoriesApi.create({
        scope: "personal",
        kind: newKind,
        authority: newAuthority,
        title: newTitle.trim(),
        body: newBody.trim(),
        subject_key: newSubjectKey.trim() || undefined,
        keywords: kws,
        shared_room_opt_in: newOptIn && newAuthority === "directive",
      });
      toast.success("Personal memory saved across all your chats");
      setCreating(false);
      setNewTitle("");
      setNewBody("");
      setNewSubjectKey("");
      setNewKeywords("");
      setNewOptIn(false);
      await loadAll();
      setSelectedId(created.memory_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not save memory");
    } finally {
      setSavingNew(false);
    }
  };
  const [promotingPersonal, setPromotingPersonal] = useState(false);
  const handlePromoteSessionToPersonal = async (d: MemoryDetail) => {
    if (promotingPersonal) return;
    setPromotingPersonal(true);
    try {
      const created = await memoriesApi.create({
        scope: "personal",
        kind: d.kind,
        authority: d.authority,
        title: d.title,
        body: d.body,
        subject_key: d.subject_key || undefined,
        keywords: d.keywords ?? [],
        shared_room_opt_in: false,
      });
      toast.success("Saved to Personal scope — now applies across all your personal sessions");
      await loadAll();
      setSelectedId(created.memory_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not promote memory to personal scope");
    } finally {
      setPromotingPersonal(false);
    }
  };
  return {
    newSubjectKey,
    setNewSubjectKey,
    newKeywords,
    setNewKeywords,
    newOptIn,
    setNewOptIn,
    savingNew,
    handleCreate,
    promotingPersonal,
    handlePromoteSessionToPersonal,
  };
}

type UseMemoryEditOptions = {
  editAuthority: MemoryAuthority;
  loadAll: () => Promise<void>;
  detail: MemoryDetail | null;
  setEditing: Dispatch<SetStateAction<boolean>>;
  editTitle: string;
  editBody: string;
  editKeywords: string;
  editOptIn: boolean;
  loadDetail: (id: string) => Promise<void>;
};

function useMemoryEdit({
  editAuthority,
  loadAll,
  detail,
  setEditing,
  editTitle,
  editBody,
  editKeywords,
  editOptIn,
  loadDetail,
}: UseMemoryEditOptions) {
  const [savingEdit, setSavingEdit] = useState(false);
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || savingEdit) return;
    setSavingEdit(true);
    try {
      const kws = editKeywords
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await memoriesApi.patch(detail.memory_id, {
        title: editTitle.trim(),
        body: editBody.trim(),
        keywords: kws,
        authority: editAuthority,
        shared_room_opt_in: detail.scope === "personal" ? editOptIn : undefined,
      });
      toast.success("Memory updated");
      setEditing(false);
      await Promise.all([loadAll(), loadDetail(detail.memory_id)]);
    } catch (err) {
      toast.error((err as Error).message || "Could not update memory");
    } finally {
      setSavingEdit(false);
    }
  };
  return { savingEdit, handleSaveEdit };
}

type UseMemoryActionsOptions = {
  loadAll: () => Promise<void>;
  selectedId: string | null;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  detail: MemoryDetail | null;
  setShareOpen: Dispatch<SetStateAction<boolean>>;
  loadDetail: (id: string) => Promise<void>;
};

function useMemoryActions({
  loadAll,
  selectedId,
  setSelectedId,
  detail,
  setShareOpen,
  loadDetail,
}: UseMemoryActionsOptions) {
  const handleConfirmCandidate = async (m: GovernedMemory) => {
    let confirmUntrusted = false;
    if (m.untrusted) {
      const ok = await confirmDialog({
        title: `Confirm untrusted candidate “${m.title}”?`,
        body: "This candidate originated during a run that read untrusted external data. Only activate it if you have verified its exact text.",
        confirm: "Verify & activate",
        danger: true,
      });
      if (!ok) return;
      confirmUntrusted = true;
    }
    try {
      await memoriesApi.confirm(m.memory_id, confirmUntrusted ? { confirm_untrusted: true } : undefined);
      toast.success(`"${m.title}" is now active across sessions`);
      await loadAll();
      if (selectedId === m.memory_id) await loadDetail(m.memory_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not confirm memory");
    }
  };
  const handleUndo = async (m: GovernedMemory) => {
    try {
      const res = await memoriesApi.undo(m.memory_id);
      toast.success(res.restored_memory_id ? "Undone and restored previous memory" : "Memory removed");
      setSelectedId(res.restored_memory_id ?? null);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not undo memory");
    }
  };
  const handleDelete = async (m: GovernedMemory) => {
    const scopeNote =
      m.scope === "personal" || m.scope === "session"
        ? "Only metadata and a SHA-256 hash remain in the audit ledger."
        : "Room and division changes are recorded in the audit ledger.";
    const ok = await confirmDialog({
      title: `Delete “${m.title}”?`,
      body: scopeNote,
      confirm: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await memoriesApi.remove(m.memory_id);
      toast.success("Memory deleted");
      if (selectedId === m.memory_id) setSelectedId(null);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete memory");
    }
  };
  const [shareRecipients, setShareRecipients] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [sharing, setSharing] = useState(false);
  const handleShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || sharing) return;
    const ids = shareRecipients
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!ids.length) {
      toast.error("Enter at least one colleague principal ID");
      return;
    }
    setSharing(true);
    try {
      await memoriesApi.share(detail.memory_id, ids, shareNote.trim());
      toast.success("Share offer sent");
      setShareOpen(false);
      setShareRecipients("");
      setShareNote("");
      await Promise.all([loadAll(), loadDetail(detail.memory_id)]);
    } catch (err) {
      toast.error((err as Error).message || "Could not share memory");
    } finally {
      setSharing(false);
    }
  };
  return {
    handleConfirmCandidate,
    handleUndo,
    handleDelete,
    shareRecipients,
    setShareRecipients,
    shareNote,
    setShareNote,
    sharing,
    handleShareSubmit,
  };
}

type UsePublishRequestsOptions = {
  loadAll: () => Promise<void>;
  detail: MemoryDetail | null;
  setPublishOpen: Dispatch<SetStateAction<boolean>>;
  loadDetail: (id: string) => Promise<void>;
  publishKind: "publish_division" | "publish_space" | "upgrade_room_directive";
  publishTargetId: string;
  publishAuthority: MemoryAuthority;
};

function usePublishRequests({
  loadAll,
  detail,
  setPublishOpen,
  loadDetail,
  publishKind,
  publishTargetId,
  publishAuthority,
}: UsePublishRequestsOptions) {
  const [publishRationale, setPublishRationale] = useState("");
  const [publishing, setPublishing] = useState(false);
  const handlePublishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || publishing) return;
    setPublishing(true);
    try {
      const res = await memoriesApi.publish(detail.memory_id, {
        request_kind: publishKind,
        target_division_id: publishKind === "publish_division" ? publishTargetId : undefined,
        target_space_id: publishKind === "publish_space" ? publishTargetId : undefined,
        target_authority: publishAuthority,
        rationale: publishRationale.trim(),
      });
      toast.success(
        res.applied_directly ? "Published directly" : "Publication request submitted for approval in Inbox",
      );
      setPublishOpen(false);
      setPublishRationale("");
      await Promise.all([loadAll(), loadDetail(detail.memory_id)]);
    } catch (err) {
      toast.error((err as Error).message || "Could not publish memory");
    } finally {
      setPublishing(false);
    }
  };
  const handleRespondShare = async (sh: MemoryShare, action: "accept" | "reaccept" | "decline" | "mute") => {
    try {
      await memoriesApi.respondShare(sh.share_id, action);
      toast.success(
        action === "accept" || action === "reaccept"
          ? "Shared memory accepted"
          : action === "mute"
            ? "Shared memory muted"
            : "Share declined",
      );
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not update share");
    }
  };
  const [attestedReqs, setAttestedReqs] = useState<Record<string, boolean>>({});
  const handleDecideRequest = async (req: MemoryChangeRequest, allow: boolean) => {
    const needsAttest = req.request_kind !== "remove_active";
    if (allow && needsAttest && !attestedReqs[req.request_id]) {
      toast.error("Confirm that you reviewed the frozen memory snapshot first.");
      return;
    }
    try {
      await memoriesApi.decideChangeRequest(req.request_id, {
        allow,
        reviewed_sha256: allow ? req.snapshot_sha256 : undefined,
      });
      toast.success(allow ? "Request approved and applied" : "Request declined");
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not decide request");
    }
  };
  return {
    publishRationale,
    setPublishRationale,
    publishing,
    handlePublishSubmit,
    handleRespondShare,
    attestedReqs,
    setAttestedReqs,
    handleDecideRequest,
  };
}

type MemoryTabsProps = {
  navigate: (route: AppRoute) => void;
  shares: { incoming: MemoryShare[]; outgoing: MemoryShare[] };
  tab: MemoriesTab;
  setTab: Dispatch<SetStateAction<MemoriesTab>>;
  personalMemories: GovernedMemory[];
  spaceMemories: GovernedMemory[];
  divisionMemories: GovernedMemory[];
  candidateMemories: GovernedMemory[];
  pendingRequests: MemoryChangeRequest[];
};

function MemoryTabs({
  navigate,
  shares,
  tab,
  setTab,
  personalMemories,
  spaceMemories,
  divisionMemories,
  candidateMemories,
  pendingRequests,
}: MemoryTabsProps) {
  return (
    <Tabs
      label="Memory governance scopes"
      value={tab}
      onChange={(next) => {
        setTab(next);
        navigate({ view: "memories", tab: next });
      }}
      items={[
        { id: "personal", label: "My Personal & Session", count: personalMemories.length },
        { id: "shared", label: "Shared with Me", count: shares.incoming.length },
        { id: "space", label: "Room Context", count: spaceMemories.length },
        { id: "division", label: "Division Standards", count: divisionMemories.length },
        { id: "candidates", label: "Learning / Suggested", count: candidateMemories.length },
        { id: "requests", label: "Pending Requests", count: pendingRequests.length },
      ]}
    />
  );
}

type MemoryFiltersProps = {
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  tab: MemoriesTab;
  personalMemories: GovernedMemory[];
  personalOnlyCount: number;
  sessionOnlyCount: number;
  scopeFilter: PersonalScopeFilter;
  setScopeFilter: Dispatch<SetStateAction<PersonalScopeFilter>>;
};

function MemoryFilters({
  query,
  setQuery,
  tab,
  personalMemories,
  personalOnlyCount,
  sessionOnlyCount,
  scopeFilter,
  setScopeFilter,
}: MemoryFiltersProps) {
  return (
    <div className="page-filters">
      <div className="page-search" style={{ flex: "0 1 360px", maxWidth: 420 }}>
        <Search size={14} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search memories by keyword, subject, or phrase…"
        />
      </div>
      {query && (
        <Button size="sm" variant="ghost" onClick={() => setQuery("")}>
          Clear
        </Button>
      )}
      {tab === "personal" && personalMemories.length > 0 && (
        <div
          role="group"
          aria-label="Filter personal or session scope"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            padding: 2,
            borderRadius: 8,
            background: "var(--seg)",
            border: "1px solid var(--line)",
          }}
        >
          {(
            [
              { id: "all", label: `All (${personalMemories.length})` },
              { id: "personal", label: `Personal (${personalOnlyCount})` },
              { id: "session", label: `This chat (${sessionOnlyCount})` },
            ] as const
          ).map((opt) => {
            const active = scopeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setScopeFilter(opt.id)}
                style={{
                  height: 26,
                  padding: "0 10px",
                  border: 0,
                  borderRadius: 6,
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  background: active ? "var(--seg-on)" : "transparent",
                  color: active ? "var(--text)" : "var(--muted-text)",
                  boxShadow: active ? "var(--shadow-card)" : "none",
                  cursor: "pointer",
                  transition: "background-color 120ms ease, color 120ms ease",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

type NewMemoryHeaderProps = { setCreating: Dispatch<SetStateAction<boolean>> };

function NewMemoryHeader({ setCreating }: NewMemoryHeaderProps) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 14.5 }}>New personal memory</strong>
          <Badge variant="accent">Personal · all your chats</Badge>
        </div>
        <p style={{ margin: "3px 0 0", fontSize: 12.5, color: "var(--muted-text)" }}>
          Applies automatically across all your personal sessions. Stay off in shared rooms unless you opt in
          below.
        </p>
      </div>
      <button
        type="button"
        className="head-icon-btn"
        onClick={() => setCreating(false)}
        aria-label="Close"
        style={{ width: 28, height: 28 }}
      >
        <X size={15} />
      </button>
    </div>
  );
}

type NewMemoryDetailsProps = {
  newKind: MemoryKind;
  setNewKind: Dispatch<SetStateAction<MemoryKind>>;
  newAuthority: MemoryAuthority;
  setNewAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  newSubjectKey: string;
  setNewSubjectKey: Dispatch<SetStateAction<string>>;
  newKeywords: string;
  setNewKeywords: Dispatch<SetStateAction<string>>;
};

function NewMemoryDetails({
  newKind,
  setNewKind,
  newAuthority,
  setNewAuthority,
  newSubjectKey,
  setNewSubjectKey,
  newKeywords,
  setNewKeywords,
}: NewMemoryDetailsProps) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
        gap: 10,
      }}
    >
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl" style={{ fontWeight: 500 }}>
          Kind
        </span>
        <select
          className="version-select"
          value={newKind}
          onChange={(e) => setNewKind(e.target.value as MemoryKind)}
        >
          <option value="preference">Preference</option>
          <option value="correction">Correction</option>
          <option value="procedure">Procedure</option>
          <option value="decision">Decision</option>
          <option value="fact">Fact</option>
          <option value="reference">Reference</option>
        </select>
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl" style={{ fontWeight: 500 }}>
          Authority
        </span>
        <select
          className="version-select"
          value={newAuthority}
          onChange={(e) => setNewAuthority(e.target.value as MemoryAuthority)}
        >
          <option value="directive">Directive (instructs agent)</option>
          <option value="data">Data (reference only)</option>
        </select>
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl" style={{ fontWeight: 500 }}>
          Subject key
        </span>
        <Input
          value={newSubjectKey}
          onChange={(e) => setNewSubjectKey(e.target.value)}
          placeholder="e.g. output.currency"
        />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl" style={{ fontWeight: 500 }}>
          Keywords
        </span>
        <Input
          value={newKeywords}
          onChange={(e) => setNewKeywords(e.target.value)}
          placeholder="comma-separated"
        />
      </label>
    </div>
  );
}

type NewMemoryActionsProps = { setCreating: Dispatch<SetStateAction<boolean>>; savingNew: boolean };

function NewMemoryActions({ setCreating, savingNew }: NewMemoryActionsProps) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "flex-end",
        gap: 8,
        paddingTop: 4,
        borderTop: "1px solid var(--line)",
      }}
    >
      <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>
        Cancel
      </Button>
      <Button size="sm" variant="accent" type="submit" disabled={savingNew}>
        {savingNew ? "Saving…" : "Save memory"}
      </Button>
    </div>
  );
}

type ShareRequestsListProps = {
  shares: { incoming: MemoryShare[]; outgoing: MemoryShare[] };
  loadAll: () => Promise<void>;
  handleRespondShare: (sh: MemoryShare, action: "accept" | "reaccept" | "decline" | "mute") => Promise<void>;
};

function ShareRequestsList({ shares, loadAll, handleRespondShare }: ShareRequestsListProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {shares.incoming.length === 0 ? (
        <div className="page-empty">
          <Share2 size={20} />
          <h2>No shared memories yet</h2>
          <p>When a colleague shares a personal memory with you, accept or review updates here.</p>
        </div>
      ) : (
        shares.incoming.map((sh) => {
          const derived = isTitleDerivedFromBody(sh.title, sh.body);
          return (
            <div
              key={sh.share_id}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 12,
                padding: "14px 16px",
                background: "var(--card)",
                boxShadow: "var(--shadow-card)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  {!derived && <strong style={{ fontSize: 14 }}>{sh.title}</strong>}
                  <Badge variant={sh.authority === "directive" ? "success" : "secondary"}>
                    {sh.authority}
                  </Badge>
                  <Badge variant={sh.status === "accepted" ? "success" : "warning"}>{sh.status}</Badge>
                  {sh.needs_reacceptance && (
                    <Badge variant="warning">Updated to v{sh.version} — review diff to re-accept</Badge>
                  )}
                </div>
                <span className="lbl">From {sh.owner_name || sh.owner_id}</span>
              </div>
              {sh.note && <div className="lbl">Note: {sh.note}</div>}
              {sh.needs_reacceptance && sh.accepted_body ? (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 12.5 }}>
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      border: "1px solid var(--line)",
                      background: "var(--surface-subtle)",
                    }}
                  >
                    <div className="lbl" style={{ marginBottom: 4, fontWeight: 600 }}>
                      Currently active (accepted v{sh.accepted_version})
                    </div>
                    <div style={{ color: "var(--text)", lineHeight: 1.5 }}>{sh.accepted_body}</div>
                  </div>
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      border: "1px solid var(--warn-line)",
                      background: "var(--warn-bg)",
                    }}
                  >
                    <div
                      className="lbl"
                      style={{ marginBottom: 4, fontWeight: 600, color: "var(--warn-ink)" }}
                    >
                      Latest update (v{sh.version})
                    </div>
                    <div style={{ color: "var(--text)", lineHeight: 1.5 }}>{sh.body}</div>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--text)" }}>{sh.body}</div>
              )}
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  justifyContent: "flex-end",
                  paddingTop: 8,
                  borderTop: "1px solid var(--line)",
                }}
              >
                {sh.status === "offered" && (
                  <>
                    <Button size="sm" variant="accent" onClick={() => void handleRespondShare(sh, "accept")}>
                      <Check size={13} /> Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleRespondShare(sh, "decline")}
                    >
                      Decline
                    </Button>
                  </>
                )}
                {sh.needs_reacceptance && (
                  <Button size="sm" variant="accent" onClick={() => void handleRespondShare(sh, "reaccept")}>
                    <Check size={13} /> Re-accept v{sh.version}
                  </Button>
                )}
                {sh.status === "accepted" && (
                  <Button size="sm" variant="ghost" onClick={() => void handleRespondShare(sh, "mute")}>
                    Mute
                  </Button>
                )}
                {sh.status === "muted" && (
                  <Button size="sm" variant="outline" onClick={() => void handleRespondShare(sh, "accept")}>
                    Unmute
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await memoriesApi.revokeShare(sh.share_id);
                    toast.success("Removed shared memory");
                    await loadAll();
                  }}
                >
                  Remove
                </Button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

type PublishRequestsListProps = {
  me: Person;
  requests: MemoryChangeRequest[];
  loadAll: () => Promise<void>;
  attestedReqs: Record<string, boolean>;
  setAttestedReqs: Dispatch<SetStateAction<Record<string, boolean>>>;
  handleDecideRequest: (req: MemoryChangeRequest, allow: boolean) => Promise<void>;
};

type PublishRequestActionsProps = {
  me: Person;
  loadAll: () => Promise<void>;
  attestedReqs: Record<string, boolean>;
  handleDecideRequest: (req: MemoryChangeRequest, allow: boolean) => Promise<void>;
  req: MemoryChangeRequest;
};

function PublishRequestActions({
  me,
  loadAll,
  attestedReqs,
  handleDecideRequest,
  req,
}: PublishRequestActionsProps) {
  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        justifyContent: "flex-end",
        paddingTop: 8,
        borderTop: "1px solid var(--line)",
      }}
    >
      {req.can_decide && (
        <>
          <Button
            size="sm"
            variant="accent"
            disabled={req.request_kind !== "remove_active" && !attestedReqs[req.request_id]}
            onClick={() => void handleDecideRequest(req, true)}
          >
            <Check size={13} /> Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleDecideRequest(req, false)}>
            Decline
          </Button>
        </>
      )}
      {req.requested_by === me.principal_id && (
        <Button
          size="sm"
          variant="ghost"
          onClick={async () => {
            try {
              await memoriesApi.cancelChangeRequest(req.request_id);
              toast.success("Request cancelled");
              await loadAll();
            } catch (err) {
              toast.error((err as Error).message || "Could not cancel request");
            }
          }}
        >
          Cancel
        </Button>
      )}
    </div>
  );
}

function PublishRequestsList({
  me,
  requests,
  loadAll,
  attestedReqs,
  setAttestedReqs,
  handleDecideRequest,
}: PublishRequestsListProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {requests.length === 0 ? (
        <div className="page-empty">
          <Shield size={20} />
          <h2>No pending memory requests</h2>
          <p>Agent removal proposals, room directive confirmations, and division publications appear here.</p>
        </div>
      ) : (
        requests.map((req) => {
          const derived = isTitleDerivedFromBody(req.snapshot_title || "", req.snapshot_body || "");
          return (
            <div
              key={req.request_id}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 12,
                padding: "14px 16px",
                background: "var(--card)",
                boxShadow: "var(--shadow-card)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  {!derived && (
                    <strong style={{ fontSize: 14 }}>{req.snapshot_title || req.request_kind}</strong>
                  )}
                  <Badge variant="outline">{req.request_kind.replace(/_/g, " ")}</Badge>
                  <Badge variant={req.target_authority === "directive" ? "success" : "secondary"}>
                    {req.target_authority}
                  </Badge>
                  <Badge
                    variant={
                      req.status === "pending"
                        ? "warning"
                        : req.status === "applied"
                          ? "success"
                          : "secondary"
                    }
                  >
                    {req.status}
                  </Badge>
                  {req.untrusted_source && (
                    <Badge variant="warning">
                      <AlertTriangle size={11} /> Run read untrusted external data
                    </Badge>
                  )}
                </div>
                <span className="lbl">
                  By {req.requested_by_name || req.requested_by} · {dateTime(req.created_at)}
                </span>
              </div>
              {req.rationale && (
                <div style={{ fontSize: 12.5, color: "var(--soft)" }}>
                  <span className="lbl" style={{ marginRight: 6 }}>
                    Rationale:
                  </span>
                  {req.rationale}
                </div>
              )}
              {req.snapshot_body && (
                <div
                  style={{
                    fontSize: 13,
                    lineHeight: 1.5,
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                    background: "var(--surface-subtle)",
                    color: "var(--text)",
                  }}
                >
                  {req.snapshot_body}
                </div>
              )}
              <div className="lbl" style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>
                SHA-256: {req.snapshot_sha256.slice(0, 16)}…
              </div>
              {req.status === "pending" && req.can_decide && req.request_kind !== "remove_active" && (
                <label
                  className="lbl"
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    cursor: "pointer",
                    color: "var(--soft)",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(attestedReqs[req.request_id])}
                    onChange={(e) =>
                      setAttestedReqs((prev) => ({ ...prev, [req.request_id]: e.target.checked }))
                    }
                  />
                  I reviewed this frozen memory snapshot (<code>{req.snapshot_sha256.slice(0, 12)}…</code>)
                </label>
              )}
              {req.status === "pending" && (
                <PublishRequestActions
                  me={me}
                  loadAll={loadAll}
                  attestedReqs={attestedReqs}
                  handleDecideRequest={handleDecideRequest}
                  req={req}
                />
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

type MemoryListProps = {
  memories: GovernedMemory[];
  loading: boolean;
  tab: "space" | "personal" | "division" | "candidates";
  selectedId: string | null;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  visibleMemories: GovernedMemory[];
  handleConfirmCandidate: (m: GovernedMemory) => Promise<void>;
  handleUndo: (m: GovernedMemory) => Promise<void>;
  handleDelete: (m: GovernedMemory) => Promise<void>;
};

type MemoryRowHeaderProps = { m: GovernedMemory; derived: boolean; clippedBody: string };

function MemoryRowHeader({ m, derived, clippedBody }: MemoryRowHeaderProps) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 12,
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        {derived ? (
          <div
            style={{
              fontSize: 13.5,
              fontWeight: 550,
              lineHeight: 1.48,
              color: "var(--text)",
              overflowWrap: "anywhere",
            }}
          >
            {clippedBody}
          </div>
        ) : (
          <>
            <div
              style={{
                fontSize: 14,
                fontWeight: 600,
                lineHeight: 1.38,
                color: "var(--text)",
                overflowWrap: "anywhere",
              }}
            >
              {m.title}
            </div>
            <div
              style={{
                marginTop: 4,
                fontSize: 12.5,
                lineHeight: 1.5,
                color: "var(--muted-text)",
                overflowWrap: "anywhere",
              }}
            >
              {clippedBody}
            </div>
          </>
        )}
      </div>
      <span
        className="lbl"
        style={{
          whiteSpace: "nowrap",
          fontVariantNumeric: "tabular-nums",
          padding: "2px 7px",
          borderRadius: 999,
          background: "var(--surface-subtle)",
          border: "1px solid var(--line)",
          flexShrink: 0,
        }}
      >
        Used {m.hit_count}×
      </span>
    </div>
  );
}

type MemoryRowFooterProps = {
  handleConfirmCandidate: (m: GovernedMemory) => Promise<void>;
  handleUndo: (m: GovernedMemory) => Promise<void>;
  handleDelete: (m: GovernedMemory) => Promise<void>;
  m: GovernedMemory;
};

function MemoryRowFooter({ handleConfirmCandidate, handleUndo, handleDelete, m }: MemoryRowFooterProps) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 8,
        flexWrap: "wrap",
        paddingTop: 8,
        borderTop: "1px solid color-mix(in srgb, var(--line) 70%, transparent)",
      }}
    >
      <span className="lbl" style={{ overflowWrap: "anywhere" }}>
        {m.space_name ? `${m.space_name} · ` : m.division_name ? `${m.division_name} · ` : ""}
        {m.subject_key ? `${m.subject_key} · ` : ""}v{m.version} · {dateTime(m.updated_at)}
      </span>
      <div style={{ display: "flex", gap: 4, alignItems: "center" }} onClick={(e) => e.stopPropagation()}>
        {m.status === "candidate" && (
          <Button size="sm" variant="accent" onClick={() => void handleConfirmCandidate(m)}>
            <Check size={12} /> Save across sessions
          </Button>
        )}
        {(m.origin === "agent" || m.origin === "extractor" || Boolean(m.supersedes_id)) && m.can_edit && (
          <Button size="sm" variant="ghost" title="Undo save" onClick={() => void handleUndo(m)}>
            <Undo2 size={12} /> Undo
          </Button>
        )}
        {m.can_delete && (
          <Button size="sm" variant="ghost" title="Delete memory" onClick={() => void handleDelete(m)}>
            <Trash2 size={12} />
          </Button>
        )}
      </div>
    </div>
  );
}

function MemoryList({
  memories,
  loading,
  tab,
  selectedId,
  setSelectedId,
  visibleMemories,
  handleConfirmCandidate,
  handleUndo,
  handleDelete,
}: MemoryListProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {loading && memories.length === 0 ? (
        <div
          style={{
            padding: "20px 16px",
            borderRadius: 12,
            border: "1px solid var(--line)",
            background: "var(--card)",
            color: "var(--muted-text)",
            fontSize: 13,
          }}
        >
          Loading memories…
        </div>
      ) : visibleMemories.length === 0 ? (
        <div className="page-empty">
          <Brain size={22} />
          <h2>No memories here yet</h2>
          <p>
            {tab === "candidates"
              ? "Repeated patterns noticed across sessions appear here before becoming permanent."
              : "Create a personal memory or correct an agent during a session to see it governed here."}
          </p>
        </div>
      ) : (
        visibleMemories.map((m) => {
          const selected = selectedId === m.memory_id;
          const derived = isTitleDerivedFromBody(m.title, m.body);
          const sc = memoryScopeMeta(m.effective_scope || m.scope);
          const clippedBody = m.body.length > 210 ? `${m.body.slice(0, 210).trimEnd()}…` : m.body;

          return (
            <div
              key={m.memory_id}
              role="button"
              tabIndex={0}
              onClick={() => setSelectedId(m.memory_id)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedId(m.memory_id);
                }
              }}
              style={{
                border: `1px solid ${selected ? "var(--brand-accent)" : "var(--line)"}`,
                borderRadius: 12,
                padding: "13px 15px",
                background: selected
                  ? "color-mix(in srgb, var(--brand-accent) 7%, var(--card))"
                  : "var(--card)",
                boxShadow: selected
                  ? "0 0 0 1px color-mix(in srgb, var(--brand-accent) 30%, transparent), var(--shadow-card)"
                  : "var(--shadow-card)",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                gap: 8,
                transition: "border-color 140ms ease, background-color 140ms ease",
              }}
            >
              <MemoryRowHeader m={m} derived={derived} clippedBody={clippedBody} />

              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <Badge variant={sc.variant} title={sc.hint}>
                  {sc.label}
                </Badge>
                <Badge variant={m.authority === "directive" ? "success" : "secondary"}>{m.authority}</Badge>
                <Badge variant="outline">{m.kind}</Badge>
                {m.graduation_ready && (
                  <Badge variant="warning">
                    <Sparkles size={11} /> Seen in {m.distinct_sessions} sessions — Ready to save
                  </Badge>
                )}
                {m.shared_room_opt_in && <Badge variant="outline">Shared-room opt-in</Badge>}
                {m.untrusted && <Badge variant="warning">Untrusted data</Badge>}
              </div>

              <MemoryRowFooter
                handleConfirmCandidate={handleConfirmCandidate}
                handleUndo={handleUndo}
                handleDelete={handleDelete}
                m={m}
              />
            </div>
          );
        })
      )}
    </div>
  );
}

type MemoryDetailHeaderProps = {
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  detail: MemoryDetail;
  editing: boolean;
  detailDerived: boolean;
  detailScope: { label: string; hint: string; variant: "accent" | "secondary" | "outline" } | null;
};

function MemoryDetailHeader({
  setSelectedId,
  detail,
  editing,
  detailDerived,
  detailScope,
}: MemoryDetailHeaderProps) {
  return (
    <div
      style={{
        padding: "16px 18px 14px",
        borderBottom: "1px solid var(--line)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {detailScope && (
            <Badge variant={detailScope.variant} title={detailScope.hint}>
              {detailScope.label}
            </Badge>
          )}
          <Badge variant={detail.authority === "directive" ? "success" : "secondary"}>
            {detail.authority}
          </Badge>
          <Badge variant="outline">{detail.kind}</Badge>
          {detail.status === "candidate" && <Badge variant="warning">Suggested</Badge>}
          {detail.untrusted && (
            <Badge variant="warning">
              <AlertTriangle size={11} /> Untrusted data
            </Badge>
          )}
        </div>
        <button
          type="button"
          className="head-icon-btn"
          onClick={() => setSelectedId(null)}
          aria-label="Close detail"
          style={{ width: 28, height: 28, flexShrink: 0 }}
        >
          <X size={15} />
        </button>
      </div>

      {!editing && !detailDerived && (
        <h3
          style={{
            margin: 0,
            fontSize: 16,
            fontWeight: 600,
            lineHeight: 1.35,
            color: "var(--text)",
          }}
        >
          {detail.title}
        </h3>
      )}

      <div className="lbl">
        {detailScope?.hint ? `${detailScope.hint} · ` : ""}v{detail.version} · Used {detail.hit_count} times
        {detail.subject_key ? ` · ${detail.subject_key}` : ""}
      </div>
    </div>
  );
}

type MemoryEditFormProps = {
  editAuthority: MemoryAuthority;
  setEditAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  detail: MemoryDetail;
  setEditing: Dispatch<SetStateAction<boolean>>;
  editTitle: string;
  setEditTitle: Dispatch<SetStateAction<string>>;
  editBody: string;
  setEditBody: Dispatch<SetStateAction<string>>;
  editKeywords: string;
  setEditKeywords: Dispatch<SetStateAction<string>>;
  editOptIn: boolean;
  setEditOptIn: Dispatch<SetStateAction<boolean>>;
  savingEdit: boolean;
  handleSaveEdit: (e: React.FormEvent) => Promise<void>;
};

function MemoryEditForm({
  editAuthority,
  setEditAuthority,
  detail,
  setEditing,
  editTitle,
  setEditTitle,
  editBody,
  setEditBody,
  editKeywords,
  setEditKeywords,
  editOptIn,
  setEditOptIn,
  savingEdit,
  handleSaveEdit,
}: MemoryEditFormProps) {
  return (
    <form
      onSubmit={(e) => void handleSaveEdit(e)}
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Title" />
      <textarea
        rows={4}
        required
        value={editBody}
        onChange={(e) => setEditBody(e.target.value)}
        className="sidecard-textarea"
        style={{
          background: "var(--surface-subtle)",
          borderRadius: 8,
          padding: "10px 12px",
        }}
      />
      <Input
        value={editKeywords}
        onChange={(e) => setEditKeywords(e.target.value)}
        placeholder="Keywords (comma-separated)"
      />
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <select
          className="version-select"
          value={editAuthority}
          onChange={(e) => setEditAuthority(e.target.value as MemoryAuthority)}
        >
          <option value="directive">Directive</option>
          <option value="data">Data</option>
        </select>
        {detail.scope === "personal" && editAuthority === "directive" && detail.label_ids.length === 0 && (
          <label className="lbl" style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
            <input type="checkbox" checked={editOptIn} onChange={(e) => setEditOptIn(e.target.checked)} />
            Opt in for shared rooms
          </label>
        )}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="accent" type="submit" disabled={savingEdit}>
          {savingEdit ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

type MemoryDetailBodyProps = {
  divisions: { division_id: string; display_name: string }[];
  detail: MemoryDetail;
  setEditing: Dispatch<SetStateAction<boolean>>;
  setShareOpen: Dispatch<SetStateAction<boolean>>;
  setPublishOpen: Dispatch<SetStateAction<boolean>>;
  promotingPersonal: boolean;
  handlePromoteSessionToPersonal: (d: MemoryDetail) => Promise<void>;
  handleConfirmCandidate: (m: GovernedMemory) => Promise<void>;
  handleDelete: (m: GovernedMemory) => Promise<void>;
  setPublishKind: Dispatch<SetStateAction<"publish_division" | "publish_space" | "upgrade_room_directive">>;
  setPublishTargetId: Dispatch<SetStateAction<string>>;
  nonPersonalSpaces: Space[];
  detailDerived: boolean;
};

function MemoryDetailBody({
  divisions,
  detail,
  setEditing,
  setShareOpen,
  setPublishOpen,
  promotingPersonal,
  handlePromoteSessionToPersonal,
  handleConfirmCandidate,
  handleDelete,
  setPublishKind,
  setPublishTargetId,
  nonPersonalSpaces,
  detailDerived,
}: MemoryDetailBodyProps) {
  return (
    <>
      <div
        style={{
          fontSize: detailDerived ? 14.5 : 13.5,
          fontWeight: detailDerived ? 500 : 400,
          lineHeight: 1.55,
          color: "var(--text)",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
        }}
      >
        {detail.body}
      </div>

      {detail.keywords && detail.keywords.length > 0 && (
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
          <span className="lbl" style={{ marginRight: 2 }}>
            Keywords:
          </span>
          {detail.keywords.map((kw) => (
            <span
              key={kw}
              style={{
                fontSize: 11,
                padding: "1px 7px",
                borderRadius: 6,
                background: "var(--surface-subtle)",
                border: "1px solid var(--line)",
                color: "var(--soft)",
              }}
            >
              {kw}
            </span>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {detail.can_edit && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <Pencil size={12} /> Edit
          </Button>
        )}
        {detail.status === "candidate" && detail.can_edit && (
          <Button size="sm" variant="accent" onClick={() => void handleConfirmCandidate(detail)}>
            <Check size={12} /> Save across sessions
          </Button>
        )}
        {detail.scope === "session" &&
          detail.status === "active" &&
          detail.can_edit &&
          detail.label_ids.length === 0 &&
          !detail.untrusted && (
            <Button
              size="sm"
              variant="outline"
              disabled={promotingPersonal}
              onClick={() => void handlePromoteSessionToPersonal(detail)}
            >
              <ArrowUpRight size={12} /> {promotingPersonal ? "Saving…" : "Save to Personal"}
            </Button>
          )}
        {detail.scope === "personal" && detail.status === "active" && detail.can_edit && (
          <Button size="sm" variant="outline" onClick={() => setShareOpen((v) => !v)}>
            <Share2 size={12} /> Share
          </Button>
        )}
        {detail.status === "active" && detail.can_edit && detail.scope !== "division" && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setPublishKind(
                detail.scope === "space" && detail.authority === "data"
                  ? "upgrade_room_directive"
                  : "publish_division",
              );
              setPublishTargetId(divisions[0]?.division_id ?? nonPersonalSpaces[0]?.space_id ?? "");
              setPublishOpen((v) => !v);
            }}
          >
            <Upload size={12} />{" "}
            {detail.scope === "space" ? "Upgrade / Publish" : "Publish to Space / Division"}
          </Button>
        )}
        {detail.can_delete && (
          <Button size="sm" variant="destructive" onClick={() => void handleDelete(detail)}>
            <Trash2 size={12} /> Delete
          </Button>
        )}
      </div>
    </>
  );
}

type ShareMemoryFormProps = {
  me: Person;
  people: Person[];
  setShareOpen: Dispatch<SetStateAction<boolean>>;
  shareRecipients: string;
  setShareRecipients: Dispatch<SetStateAction<string>>;
  shareNote: string;
  setShareNote: Dispatch<SetStateAction<string>>;
  sharing: boolean;
  handleShareSubmit: (e: React.FormEvent) => Promise<void>;
};

function ShareMemoryForm({
  me,
  people,
  setShareOpen,
  shareRecipients,
  setShareRecipients,
  shareNote,
  setShareNote,
  sharing,
  handleShareSubmit,
}: ShareMemoryFormProps) {
  return (
    <form
      onSubmit={(e) => void handleShareSubmit(e)}
      style={{
        padding: 12,
        borderRadius: 10,
        border: "1px solid var(--line)",
        background: "var(--surface-subtle)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <strong style={{ fontSize: 13 }}>Share with colleagues (live link with re-acceptance)</strong>
      {people.filter((p) => p.principal_id !== me.principal_id).length > 0 && (
        <select
          className="version-select"
          value=""
          onChange={(e) => {
            const picked = e.target.value;
            if (!picked) return;
            const cur = shareRecipients
              .split(/[,\s]+/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (!cur.includes(picked)) {
              setShareRecipients([...cur, picked].join(", "));
            }
          }}
        >
          <option value="">Add a colleague…</option>
          {people
            .filter((p) => p.principal_id !== me.principal_id)
            .map((p) => (
              <option key={p.principal_id} value={p.principal_id}>
                {p.display_name} ({p.principal_id})
              </option>
            ))}
        </select>
      )}
      <Input
        value={shareRecipients}
        onChange={(e) => setShareRecipients(e.target.value)}
        placeholder="Selected colleagues (comma-separated IDs)"
        list="conclave-people-datalist"
      />
      <datalist id="conclave-people-datalist">
        {people
          .filter((p) => p.principal_id !== me.principal_id)
          .map((p) => (
            <option key={p.principal_id} value={p.principal_id}>
              {p.display_name}
            </option>
          ))}
      </datalist>
      <Input value={shareNote} onChange={(e) => setShareNote(e.target.value)} placeholder="Optional note" />
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
        <Button size="sm" variant="ghost" onClick={() => setShareOpen(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="accent" type="submit" disabled={sharing}>
          {sharing ? "Sharing…" : "Send offer"}
        </Button>
      </div>
    </form>
  );
}

type PublishMemoryFormProps = {
  divisions: { division_id: string; display_name: string }[];
  detail: MemoryDetail;
  setPublishOpen: Dispatch<SetStateAction<boolean>>;
  publishKind: "publish_division" | "publish_space" | "upgrade_room_directive";
  setPublishKind: Dispatch<SetStateAction<"publish_division" | "publish_space" | "upgrade_room_directive">>;
  publishTargetId: string;
  setPublishTargetId: Dispatch<SetStateAction<string>>;
  publishAuthority: MemoryAuthority;
  setPublishAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  publishRationale: string;
  setPublishRationale: Dispatch<SetStateAction<string>>;
  publishing: boolean;
  handlePublishSubmit: (e: React.FormEvent) => Promise<void>;
  nonPersonalSpaces: Space[];
};

function PublishMemoryForm({
  divisions,
  detail,
  setPublishOpen,
  publishKind,
  setPublishKind,
  publishTargetId,
  setPublishTargetId,
  publishAuthority,
  setPublishAuthority,
  publishRationale,
  setPublishRationale,
  publishing,
  handlePublishSubmit,
  nonPersonalSpaces,
}: PublishMemoryFormProps) {
  return (
    <form
      onSubmit={(e) => void handlePublishSubmit(e)}
      style={{
        padding: 12,
        borderRadius: 10,
        border: "1px solid var(--line)",
        background: "var(--surface-subtle)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <strong style={{ fontSize: 13 }}>Publish or upgrade scope (governed approval)</strong>
      <select
        className="version-select"
        value={publishKind}
        onChange={(e) => {
          const next = e.target.value as "publish_division" | "publish_space" | "upgrade_room_directive";
          setPublishKind(next);
          if (next === "publish_division") setPublishTargetId(divisions[0]?.division_id ?? "");
          else if (next === "publish_space") setPublishTargetId(nonPersonalSpaces[0]?.space_id ?? "");
        }}
      >
        <option value="publish_division">Publish to Division (requires memory.manage approval)</option>
        <option value="publish_space">Publish to a Room</option>
        {detail.scope === "space" && (
          <option value="upgrade_room_directive">Upgrade room note to team directive (4-eyes)</option>
        )}
      </select>
      {publishKind === "publish_division" && (
        <select
          className="version-select"
          value={publishTargetId}
          onChange={(e) => setPublishTargetId(e.target.value)}
        >
          <option value="">Select division…</option>
          {divisions.map((d) => (
            <option key={d.division_id} value={d.division_id}>
              {d.display_name}
            </option>
          ))}
        </select>
      )}
      {publishKind === "publish_space" && (
        <select
          className="version-select"
          value={publishTargetId}
          onChange={(e) => setPublishTargetId(e.target.value)}
        >
          <option value="">Select room…</option>
          {nonPersonalSpaces.map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      {publishKind !== "upgrade_room_directive" && (
        <select
          className="version-select"
          value={publishAuthority}
          onChange={(e) => setPublishAuthority(e.target.value as MemoryAuthority)}
        >
          <option value="directive">Directive (team standard)</option>
          <option value="data">Data (reference note)</option>
        </select>
      )}
      <Input
        value={publishRationale}
        onChange={(e) => setPublishRationale(e.target.value)}
        placeholder="Rationale for approver…"
      />
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
        <Button size="sm" variant="ghost" onClick={() => setPublishOpen(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="accent" type="submit" disabled={publishing}>
          {publishing ? "Submitting…" : "Submit"}
        </Button>
      </div>
    </form>
  );
}

type MemoryHistoryProps = { detail: MemoryDetail };

function MemoryHistory({ detail }: MemoryHistoryProps) {
  return (
    <section style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
      <div
        style={{
          fontSize: 11.5,
          fontWeight: 600,
          letterSpacing: "0.02em",
          textTransform: "uppercase",
          color: "var(--muted-text)",
          display: "flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        <Eye size={13} /> Why Conclave saved this ({detail.evidence.length})
      </div>
      {detail.evidence.length === 0 ? (
        <div className="lbl">No provenance records.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {detail.evidence.slice(0, 8).map((ev) => (
            <div
              key={ev.evidence_id}
              style={{
                padding: "9px 11px",
                borderRadius: 8,
                border: "1px solid var(--line)",
                borderLeft: "2px solid var(--brand-accent)",
                background: "var(--surface-subtle)",
                fontSize: 12.5,
              }}
            >
              <div className="lbl" style={{ marginBottom: ev.quote ? 4 : 0 }}>
                {ev.kind} · {ev.speaker_name || ev.speaker_id || "system"}
                {ev.space_name ? ` · ${ev.space_name}` : ""} · {dateTime(ev.created_at)}
              </div>
              {ev.quote && <div style={{ color: "var(--text)", lineHeight: 1.45 }}>“{ev.quote}”</div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

type MemoryTechnicalDetailsProps = { detail: MemoryDetail };

function MemoryTechnicalDetails({ detail }: MemoryTechnicalDetailsProps) {
  return (
    <div style={{ padding: "0 18px 16px" }}>
      <details>
        <summary
          className="lbl"
          style={{
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontWeight: 550,
          }}
        >
          <Clock size={12} /> Version history ({detail.versions.length})
        </summary>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
          {detail.versions.map((v) => (
            <div
              key={v.version_id}
              style={{
                padding: "9px 11px",
                borderRadius: 8,
                border: "1px solid var(--line)",
                background: "var(--surface-subtle)",
                fontSize: 12,
              }}
            >
              <div className="lbl">
                v{v.version} · {v.edited_by_name || v.edited_by} · {v.change_note} · {dateTime(v.created_at)}
              </div>
              <div style={{ marginTop: 4, color: "var(--text)" }}>{v.body}</div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

type NewMemoryFormProps = {
  newAuthority: MemoryAuthority;
  setNewAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  setCreating: Dispatch<SetStateAction<boolean>>;
  newTitle: string;
  setNewTitle: Dispatch<SetStateAction<string>>;
  newBody: string;
  setNewBody: Dispatch<SetStateAction<string>>;
  newKind: MemoryKind;
  setNewKind: Dispatch<SetStateAction<MemoryKind>>;
  newSubjectKey: string;
  setNewSubjectKey: Dispatch<SetStateAction<string>>;
  newKeywords: string;
  setNewKeywords: Dispatch<SetStateAction<string>>;
  newOptIn: boolean;
  setNewOptIn: Dispatch<SetStateAction<boolean>>;
  savingNew: boolean;
  handleCreate: (e: React.FormEvent) => Promise<void>;
};

function NewMemoryForm({
  newAuthority,
  setNewAuthority,
  setCreating,
  newTitle,
  setNewTitle,
  newBody,
  setNewBody,
  newKind,
  setNewKind,
  newSubjectKey,
  setNewSubjectKey,
  newKeywords,
  setNewKeywords,
  newOptIn,
  setNewOptIn,
  savingNew,
  handleCreate,
}: NewMemoryFormProps) {
  return (
    <form
      onSubmit={(e) => void handleCreate(e)}
      style={{
        border: "1px solid var(--line-strong)",
        borderRadius: 12,
        padding: "18px 20px",
        background: "var(--card)",
        boxShadow: "var(--shadow-card)",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        maxWidth: 740,
      }}
    >
      <NewMemoryHeader setCreating={setCreating} />
      <Input
        value={newTitle}
        onChange={(e) => setNewTitle(e.target.value)}
        placeholder="Short title (e.g. Report currency in USD millions)"
      />
      <textarea
        rows={3}
        required
        value={newBody}
        onChange={(e) => setNewBody(e.target.value)}
        placeholder="Rule, preference, or reference note for agents to follow…"
        className="sidecard-textarea"
        style={{ background: "var(--surface-subtle)", borderRadius: 8, padding: "10px 12px" }}
      />
      <NewMemoryDetails
        newKind={newKind}
        setNewKind={setNewKind}
        newAuthority={newAuthority}
        setNewAuthority={setNewAuthority}
        newSubjectKey={newSubjectKey}
        setNewSubjectKey={setNewSubjectKey}
        newKeywords={newKeywords}
        setNewKeywords={setNewKeywords}
      />
      {newAuthority === "directive" && (
        <label className="lbl" style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={newOptIn} onChange={(e) => setNewOptIn(e.target.checked)} />
          Allow in shared rooms (unlabelled style directives only; always suppressed in Teams-bridged rooms)
        </label>
      )}
      <NewMemoryActions setCreating={setCreating} savingNew={savingNew} />
    </form>
  );
}

export function MemoriesView({ me, spaces, initialTab, focusMemoryId, navigate }: MemoriesViewProps) {
  const startTab: MemoriesTab =
    initialTab && VALID_TABS.has(initialTab as MemoriesTab) ? (initialTab as MemoriesTab) : "personal";
  const [query, setQuery] = useState("");
  const { memories, shares, requests, autoEnabled, loading, editAuthority, setEditAuthority, loadAll } =
    useMemoryLibrary(query);
  const [tab, setTab] = useState<MemoriesTab>(startTab);
  const { selectedId, setSelectedId, divisions, people } = useMemorySelection(
    initialTab,
    focusMemoryId,
    setTab,
  );
  const [publishOpen, setPublishOpen] = useState(false);
  const [detail, setDetail] = useState<MemoryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editKeywords, setEditKeywords] = useState("");
  const [editOptIn, setEditOptIn] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setEditing(false);
    setShareOpen(false);
    setPublishOpen(false);
    try {
      const d = await memoriesApi.get(id);
      setDetail(d);
      setEditTitle(d.title);
      setEditBody(d.body);
      setEditKeywords((d.keywords ?? []).join(", "));
      setEditAuthority(d.authority);
      setEditOptIn(d.shared_room_opt_in);
    } catch (err) {
      toast.error((err as Error).message || "Could not load memory detail");
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);
  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);
  const {
    personalMemories,
    personalOnlyCount,
    sessionOnlyCount,
    spaceMemories,
    divisionMemories,
    candidateMemories,
    pendingRequests,
    scopeFilter,
    setScopeFilter,
    visibleMemories,
  } = useVisibleMemories(memories, requests, tab);
  const [newAuthority, setNewAuthority] = useState<MemoryAuthority>("directive");
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newKind, setNewKind] = useState<MemoryKind>("preference");
  const {
    newSubjectKey,
    setNewSubjectKey,
    newKeywords,
    setNewKeywords,
    newOptIn,
    setNewOptIn,
    savingNew,
    handleCreate,
    promotingPersonal,
    handlePromoteSessionToPersonal,
  } = useNewMemoryForm({
    loadAll,
    setSelectedId,
    setCreating,
    newTitle,
    setNewTitle,
    newBody,
    setNewBody,
    newKind,
    newAuthority,
  });
  const { savingEdit, handleSaveEdit } = useMemoryEdit({
    editAuthority,
    loadAll,
    detail,
    setEditing,
    editTitle,
    editBody,
    editKeywords,
    editOptIn,
    loadDetail,
  });
  const {
    handleConfirmCandidate,
    handleUndo,
    handleDelete,
    shareRecipients,
    setShareRecipients,
    shareNote,
    setShareNote,
    sharing,
    handleShareSubmit,
  } = useMemoryActions({ loadAll, selectedId, setSelectedId, detail, setShareOpen, loadDetail });
  const [publishAuthority, setPublishAuthority] = useState<MemoryAuthority>("directive");
  const [publishKind, setPublishKind] = useState<
    "publish_division" | "publish_space" | "upgrade_room_directive"
  >("publish_division");
  const [publishTargetId, setPublishTargetId] = useState("");
  const {
    publishRationale,
    setPublishRationale,
    publishing,
    handlePublishSubmit,
    handleRespondShare,
    attestedReqs,
    setAttestedReqs,
    handleDecideRequest,
  } = usePublishRequests({
    loadAll,
    detail,
    setPublishOpen,
    loadDetail,
    publishKind,
    publishTargetId,
    publishAuthority,
  });
  const nonPersonalSpaces = useMemo(() => spaces.filter((s) => s.kind !== "personal" && !s.closed), [spaces]);
  const detailDerived = detail ? isTitleDerivedFromBody(detail.title, detail.body) : false;
  const detailScope = detail ? memoryScopeMeta(detail.effective_scope || detail.scope) : null;
  return (
    <Page
      testId="conclave-memories-view"
      title="Memories"
      description="Inspect, edit, share, publish, or remove everything Conclave agents remember for you."
      actions={
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!autoEnabled && <Badge variant="warning">Autonomous capture paused</Badge>}
          <Button variant="accent" size="sm" onClick={() => setCreating((v) => !v)}>
            <Plus size={14} /> New personal memory
          </Button>
        </div>
      }
      tabs={
        <MemoryTabs
          navigate={navigate}
          shares={shares}
          tab={tab}
          setTab={setTab}
          personalMemories={personalMemories}
          spaceMemories={spaceMemories}
          divisionMemories={divisionMemories}
          candidateMemories={candidateMemories}
          pendingRequests={pendingRequests}
        />
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <MemoryFilters
          query={query}
          setQuery={setQuery}
          tab={tab}
          personalMemories={personalMemories}
          personalOnlyCount={personalOnlyCount}
          sessionOnlyCount={sessionOnlyCount}
          scopeFilter={scopeFilter}
          setScopeFilter={setScopeFilter}
        />

        {creating && (
          <NewMemoryForm
            newAuthority={newAuthority}
            setNewAuthority={setNewAuthority}
            setCreating={setCreating}
            newTitle={newTitle}
            setNewTitle={setNewTitle}
            newBody={newBody}
            setNewBody={setNewBody}
            newKind={newKind}
            setNewKind={setNewKind}
            newSubjectKey={newSubjectKey}
            setNewSubjectKey={setNewSubjectKey}
            newKeywords={newKeywords}
            setNewKeywords={setNewKeywords}
            newOptIn={newOptIn}
            setNewOptIn={setNewOptIn}
            savingNew={savingNew}
            handleCreate={handleCreate}
          />
        )}

        {tab === "shared" && (
          <ShareRequestsList shares={shares} loadAll={loadAll} handleRespondShare={handleRespondShare} />
        )}

        {tab === "requests" && (
          <PublishRequestsList
            me={me}
            requests={requests}
            loadAll={loadAll}
            attestedReqs={attestedReqs}
            setAttestedReqs={setAttestedReqs}
            handleDecideRequest={handleDecideRequest}
          />
        )}

        {tab !== "shared" && tab !== "requests" && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                detail || detailLoading ? "minmax(320px, 1fr) minmax(360px, 1.05fr)" : "1fr",
              gap: 16,
              alignItems: "start",
            }}
          >
            <MemoryList
              memories={memories}
              loading={loading}
              tab={tab}
              selectedId={selectedId}
              setSelectedId={setSelectedId}
              visibleMemories={visibleMemories}
              handleConfirmCandidate={handleConfirmCandidate}
              handleUndo={handleUndo}
              handleDelete={handleDelete}
            />

            {(detail || detailLoading) && (
              <div
                style={{
                  position: "sticky",
                  top: 16,
                  maxHeight: "calc(100vh - 110px)",
                  overflowY: "auto",
                  border: "1px solid var(--line)",
                  borderRadius: 12,
                  background: "var(--card)",
                  boxShadow: "var(--shadow-card)",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                {detailLoading && !detail ? (
                  <div style={{ padding: 18 }} className="lbl">
                    Loading details…
                  </div>
                ) : detail ? (
                  <>
                    <MemoryDetailHeader
                      setSelectedId={setSelectedId}
                      detail={detail}
                      editing={editing}
                      detailDerived={detailDerived}
                      detailScope={detailScope}
                    />

                    <div
                      style={{
                        padding: "16px 18px",
                        borderBottom: "1px solid var(--line)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 14,
                      }}
                    >
                      {editing ? (
                        <MemoryEditForm
                          editAuthority={editAuthority}
                          setEditAuthority={setEditAuthority}
                          detail={detail}
                          setEditing={setEditing}
                          editTitle={editTitle}
                          setEditTitle={setEditTitle}
                          editBody={editBody}
                          setEditBody={setEditBody}
                          editKeywords={editKeywords}
                          setEditKeywords={setEditKeywords}
                          editOptIn={editOptIn}
                          setEditOptIn={setEditOptIn}
                          savingEdit={savingEdit}
                          handleSaveEdit={handleSaveEdit}
                        />
                      ) : (
                        <MemoryDetailBody
                          divisions={divisions}
                          detail={detail}
                          setEditing={setEditing}
                          setShareOpen={setShareOpen}
                          setPublishOpen={setPublishOpen}
                          promotingPersonal={promotingPersonal}
                          handlePromoteSessionToPersonal={handlePromoteSessionToPersonal}
                          handleConfirmCandidate={handleConfirmCandidate}
                          handleDelete={handleDelete}
                          setPublishKind={setPublishKind}
                          setPublishTargetId={setPublishTargetId}
                          nonPersonalSpaces={nonPersonalSpaces}
                          detailDerived={detailDerived}
                        />
                      )}

                      {shareOpen && (
                        <ShareMemoryForm
                          me={me}
                          people={people}
                          setShareOpen={setShareOpen}
                          shareRecipients={shareRecipients}
                          setShareRecipients={setShareRecipients}
                          shareNote={shareNote}
                          setShareNote={setShareNote}
                          sharing={sharing}
                          handleShareSubmit={handleShareSubmit}
                        />
                      )}

                      {publishOpen && (
                        <PublishMemoryForm
                          divisions={divisions}
                          detail={detail}
                          setPublishOpen={setPublishOpen}
                          publishKind={publishKind}
                          setPublishKind={setPublishKind}
                          publishTargetId={publishTargetId}
                          setPublishTargetId={setPublishTargetId}
                          publishAuthority={publishAuthority}
                          setPublishAuthority={setPublishAuthority}
                          publishRationale={publishRationale}
                          setPublishRationale={setPublishRationale}
                          publishing={publishing}
                          handlePublishSubmit={handlePublishSubmit}
                          nonPersonalSpaces={nonPersonalSpaces}
                        />
                      )}
                    </div>

                    <MemoryHistory detail={detail} />

                    {detail.versions.length > 1 && <MemoryTechnicalDetails detail={detail} />}
                  </>
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>
    </Page>
  );
}

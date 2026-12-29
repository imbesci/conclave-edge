import {
  AlertTriangle,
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { api, type Person, type Space } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import {
  memoriesApi,
  type GovernedMemory,
  type MemoryAuthority,
  type MemoryChangeRequest,
  type MemoryDetail,
  type MemoryKind,
  type MemoryShare,
} from "@/lib/memories";
import type { AppRoute } from "@/lib/router";
import { cn, dateTime } from "@/lib/utils";
import { Page, Tabs } from "../ui/Page";
import { Badge, Button, Input } from "../ui/primitives";

type MemoriesTab = "personal" | "shared" | "space" | "division" | "candidates" | "requests";

type MemoriesViewProps = {
  me: Person;
  spaces: Space[];
  initialTab?: string;
  focusMemoryId?: string;
  navigate: (route: AppRoute) => void;
};

const VALID_TABS = new Set<MemoriesTab>(["personal", "shared", "space", "division", "candidates", "requests"]);

function scopeLabel(scope: string): string {
  switch (scope) {
    case "session":
      return "Session";
    case "personal":
      return "Personal";
    case "shared":
      return "Shared";
    case "space":
      return "Room";
    case "division":
      return "Division";
    default:
      return scope;
  }
}

export function MemoriesView({ me, spaces, initialTab, focusMemoryId, navigate }: MemoriesViewProps) {
  const startTab: MemoriesTab =
    initialTab && VALID_TABS.has(initialTab as MemoriesTab) ? (initialTab as MemoriesTab) : "personal";
  const [tab, setTab] = useState<MemoriesTab>(startTab);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [memories, setMemories] = useState<GovernedMemory[]>([]);
  const [shares, setShares] = useState<{ incoming: MemoryShare[]; outgoing: MemoryShare[] }>({
    incoming: [],
    outgoing: [],
  });
  const [requests, setRequests] = useState<MemoryChangeRequest[]>([]);
  const [attestedReqs, setAttestedReqs] = useState<Record<string, boolean>>({});
  const loadSeqRef = useRef(0);
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(focusMemoryId ?? null);
  const [detail, setDetail] = useState<MemoryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Create form state
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newKind, setNewKind] = useState<MemoryKind>("preference");
  const [newAuthority, setNewAuthority] = useState<MemoryAuthority>("directive");
  const [newSubjectKey, setNewSubjectKey] = useState("");
  const [newKeywords, setNewKeywords] = useState("");
  const [newOptIn, setNewOptIn] = useState(false);
  const [savingNew, setSavingNew] = useState(false);

  // Edit state in detail panel
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editKeywords, setEditKeywords] = useState("");
  const [editAuthority, setEditAuthority] = useState<MemoryAuthority>("directive");
  const [editOptIn, setEditOptIn] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Share modal state
  const [shareOpen, setShareOpen] = useState(false);
  const [shareRecipients, setShareRecipients] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [sharing, setSharing] = useState(false);

  // Publish modal state
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishKind, setPublishKind] = useState<"publish_division" | "publish_space" | "upgrade_room_directive">(
    "publish_division",
  );
  const [publishTargetId, setPublishTargetId] = useState("");
  const [publishAuthority, setPublishAuthority] = useState<MemoryAuthority>("directive");
  const [publishRationale, setPublishRationale] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [divisions, setDivisions] = useState<Array<{ division_id: string; display_name: string }>>([]);
  const [people, setPeople] = useState<Person[]>([]);

  // L11: Debounce search input (250ms) so typing does not fire 4 requests per keystroke.
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQuery(trimmed), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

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
      // L11: Sequence guard — drop stale responses if a newer search/reload finished first.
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

  useEffect(() => {
    if (initialTab && VALID_TABS.has(initialTab as MemoriesTab)) {
      setTab(initialTab as MemoriesTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (focusMemoryId) setSelectedId(focusMemoryId);
  }, [focusMemoryId]);

  useEffect(() => {
    void api.divisions?.().then((d) => setDivisions(d ?? [])).catch(() => undefined);
    void api.people?.().then((p) => setPeople(p ?? [])).catch(() => undefined);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setEditing(false);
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

  const personalMemories = useMemo(
    () =>
      memories.filter(
        (m) => m.status === "active" && (m.effective_scope === "personal" || m.scope === "personal" || m.scope === "session"),
      ),
    [memories],
  );
  const spaceMemories = useMemo(
    () => memories.filter((m) => m.status === "active" && (m.effective_scope === "space" || m.scope === "space")),
    [memories],
  );
  const divisionMemories = useMemo(
    () => memories.filter((m) => m.status === "active" && (m.effective_scope === "division" || m.scope === "division")),
    [memories],
  );
  const candidateMemories = useMemo(
    () =>
      memories
        .filter((m) => m.status === "candidate")
        .sort((a, b) => Number(b.graduation_ready) - Number(a.graduation_ready) || b.distinct_sessions - a.distinct_sessions),
    [memories],
  );
  const pendingRequests = useMemo(() => requests.filter((r) => r.status === "pending"), [requests]);

  const visibleMemories = useMemo(() => {
    if (tab === "personal") return personalMemories;
    if (tab === "space") return spaceMemories;
    if (tab === "division") return divisionMemories;
    if (tab === "candidates") return candidateMemories;
    return [];
  }, [tab, personalMemories, spaceMemories, divisionMemories, candidateMemories]);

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
      toast.success("Memory saved");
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
        res.applied_directly
          ? "Published directly"
          : "Publication request submitted for approval in Inbox",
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

  const nonPersonalSpaces = useMemo(() => spaces.filter((s) => s.kind !== "personal" && !s.closed), [spaces]);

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
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Search bar */}
        <div style={{ display: "flex", gap: 8, alignItems: "center", maxWidth: 520 }}>
          <div style={{ position: "relative", flex: 1 }}>
            <Search
              size={14}
              style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", opacity: 0.55 }}
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search memories by keyword, subject, or phrase…"
              style={{ paddingLeft: 30 }}
            />
          </div>
          {query && (
            <Button size="sm" variant="ghost" onClick={() => setQuery("")}>
              Clear
            </Button>
          )}
        </div>

        {/* Create personal memory form */}
        {creating && (
          <form
            onSubmit={(e) => void handleCreate(e)}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 10,
              padding: 16,
              background: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
              maxWidth: 720,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>New personal memory</strong>
              <button type="button" className="icon-tiny" onClick={() => setCreating(false)} aria-label="Close">
                <X size={14} />
              </button>
            </div>
            <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Short title (e.g. Report currency in USD millions)" />
            <textarea
              rows={3}
              required
              value={newBody}
              onChange={(e) => setNewBody(e.target.value)}
              placeholder="Rule, preference, or reference note for agents to follow…"
              className="sidecard-textarea"
            />
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <label className="lbl" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                Kind
                <select className="version-select" value={newKind} onChange={(e) => setNewKind(e.target.value as MemoryKind)}>
                  <option value="preference">Preference</option>
                  <option value="correction">Correction</option>
                  <option value="procedure">Procedure</option>
                  <option value="decision">Decision</option>
                  <option value="fact">Fact</option>
                  <option value="reference">Reference</option>
                </select>
              </label>
              <label className="lbl" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                Authority
                <select
                  className="version-select"
                  value={newAuthority}
                  onChange={(e) => setNewAuthority(e.target.value as MemoryAuthority)}
                >
                  <option value="directive">Directive (instructs agent)</option>
                  <option value="data">Data (reference only)</option>
                </select>
              </label>
              <Input
                value={newSubjectKey}
                onChange={(e) => setNewSubjectKey(e.target.value)}
                placeholder="Subject key (e.g. output.currency)"
                style={{ width: 200 }}
              />
              <Input
                value={newKeywords}
                onChange={(e) => setNewKeywords(e.target.value)}
                placeholder="Keywords (comma-separated)"
                style={{ flex: 1, minWidth: 180 }}
              />
            </div>
            {newAuthority === "directive" && (
              <label className="lbl" style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
                <input type="checkbox" checked={newOptIn} onChange={(e) => setNewOptIn(e.target.checked)} />
                Allow in shared rooms (unlabelled style directives only; always suppressed in Teams-bridged rooms)
              </label>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="accent" type="submit" disabled={savingNew}>
                {savingNew ? "Saving…" : "Save memory"}
              </Button>
            </div>
          </form>
        )}

        {/* Tab: Shared with Me */}
        {tab === "shared" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {shares.incoming.length === 0 ? (
              <div className="page-empty">
                <Share2 size={20} />
                <h2>No shared memories yet</h2>
                <p>When a colleague shares a personal memory with you, accept or review updates here.</p>
              </div>
            ) : (
              shares.incoming.map((sh) => (
                <div
                  key={sh.share_id}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    padding: 14,
                    background: "var(--surface)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <strong>{sh.title}</strong>
                      <Badge>{sh.authority}</Badge>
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
                      <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line)" }}>
                        <div className="lbl" style={{ marginBottom: 4 }}>Currently active (accepted v{sh.accepted_version})</div>
                        <div>{sh.accepted_body}</div>
                      </div>
                      <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--warn-ink)" }}>
                        <div className="lbl" style={{ marginBottom: 4 }}>Latest update (v{sh.version})</div>
                        <div>{sh.body}</div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 13 }}>{sh.body}</div>
                  )}
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    {sh.status === "offered" && (
                      <>
                        <Button size="sm" variant="accent" onClick={() => void handleRespondShare(sh, "accept")}>
                          <Check size={13} /> Accept
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void handleRespondShare(sh, "decline")}>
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
              ))
            )}
          </div>
        )}

        {/* Tab: Pending Requests */}
        {tab === "requests" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {requests.length === 0 ? (
              <div className="page-empty">
                <Shield size={20} />
                <h2>No pending memory requests</h2>
                <p>Agent removal proposals, room directive confirmations, and division publications appear here.</p>
              </div>
            ) : (
              requests.map((req) => (
                <div
                  key={req.request_id}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    padding: 14,
                    background: "var(--surface)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <strong>{req.snapshot_title || req.request_kind}</strong>
                      <Badge>{req.request_kind.replace(/_/g, " ")}</Badge>
                      <Badge variant={req.target_authority === "directive" ? "success" : "secondary"}>
                        {req.target_authority}
                      </Badge>
                      <Badge variant={req.status === "pending" ? "warning" : req.status === "applied" ? "success" : "secondary"}>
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
                  {req.rationale && <div className="lbl">Rationale: {req.rationale}</div>}
                  {req.snapshot_body && (
                    <div style={{ fontSize: 13, padding: 10, borderRadius: 8, background: "var(--bg)" }}>
                      {req.snapshot_body}
                    </div>
                  )}
                  <div className="lbl" style={{ fontFamily: "monospace", fontSize: 11 }}>
                    SHA-256: {req.snapshot_sha256.slice(0, 16)}…
                  </div>
                  {req.status === "pending" && req.can_decide && req.request_kind !== "remove_active" && (
                    <label className="lbl" style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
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
                    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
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
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Main 2-column Memory List + Detail Inspector for personal/space/division/candidates */}
        {tab !== "shared" && tab !== "requests" && (
          <div style={{ display: "grid", gridTemplateColumns: detail || detailLoading ? "minmax(300px, 1fr) minmax(360px, 1.15fr)" : "1fr", gap: 16, alignItems: "start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {loading && memories.length === 0 ? (
                <div className="lbl">Loading memories…</div>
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
                visibleMemories.map((m) => (
                  <div
                    key={m.memory_id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(m.memory_id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") setSelectedId(m.memory_id);
                    }}
                    style={{
                      border: `1px solid ${selectedId === m.memory_id ? "var(--accent)" : "var(--line)"}`,
                      borderRadius: 10,
                      padding: 12,
                      background: "var(--surface)",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        <strong>{m.title}</strong>
                        <Badge>{scopeLabel(m.effective_scope || m.scope)}</Badge>
                        <Badge variant={m.authority === "directive" ? "success" : "secondary"}>{m.authority}</Badge>
                        <Badge>{m.kind}</Badge>
                        {m.graduation_ready && (
                          <Badge variant="warning">
                            <Sparkles size={11} /> Seen in {m.distinct_sessions} sessions — Ready to save
                          </Badge>
                        )}
                        {m.shared_room_opt_in && <Badge>Shared-room opt-in</Badge>}
                        {m.untrusted && <Badge variant="warning">Untrusted data</Badge>}
                      </div>
                      <span className="lbl" style={{ whiteSpace: "nowrap" }}>
                        Used {m.hit_count}×
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: "var(--muted-text)" }}>
                      {m.body.slice(0, 200)}
                      {m.body.length > 200 ? "…" : ""}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span className="lbl">
                        {m.space_name ? `${m.space_name} · ` : m.division_name ? `${m.division_name} · ` : ""}
                        {m.subject_key ? `${m.subject_key} · ` : ""}
                        v{m.version} · {dateTime(m.updated_at)}
                      </span>
                      <div style={{ display: "flex", gap: 6 }} onClick={(e) => e.stopPropagation()}>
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
                  </div>
                ))
              )}
            </div>

            {/* Detail & Provenance Inspector */}
            {(detail || detailLoading) && (
              <div
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 12,
                  padding: 16,
                  background: "var(--surface)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                }}
              >
                {detailLoading && !detail ? (
                  <div className="lbl">Loading details…</div>
                ) : detail ? (
                  <>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 16 }}>{detail.title}</h3>
                        <div className="lbl" style={{ marginTop: 4 }}>
                          {scopeLabel(detail.scope)} · {detail.kind} · {detail.authority} · v{detail.version} · Used {detail.hit_count} times
                        </div>
                      </div>
                      <button type="button" className="icon-tiny" onClick={() => setSelectedId(null)} aria-label="Close detail">
                        <X size={15} />
                      </button>
                    </div>

                    {editing ? (
                      <form onSubmit={(e) => void handleSaveEdit(e)} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Title" />
                        <textarea
                          rows={4}
                          required
                          value={editBody}
                          onChange={(e) => setEditBody(e.target.value)}
                          className="sidecard-textarea"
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
                            <label className="lbl" style={{ display: "flex", gap: 6, alignItems: "center" }}>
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
                    ) : (
                      <div style={{ fontSize: 13.5, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{detail.body}</div>
                    )}

                    {/* Action bar */}
                    {!editing && (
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
                            <Upload size={12} /> {detail.scope === "space" ? "Upgrade / Publish" : "Publish to Space / Division"}
                          </Button>
                        )}
                        {detail.can_delete && (
                          <Button size="sm" variant="destructive" onClick={() => void handleDelete(detail)}>
                            <Trash2 size={12} /> Delete
                          </Button>
                        )}
                      </div>
                    )}

                    {/* Inline Share form */}
                    {shareOpen && (
                      <form
                        onSubmit={(e) => void handleShareSubmit(e)}
                        style={{ padding: 12, borderRadius: 8, border: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 8 }}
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
                    )}

                    {/* Inline Publish / Upgrade form */}
                    {publishOpen && (
                      <form
                        onSubmit={(e) => void handlePublishSubmit(e)}
                        style={{ padding: 12, borderRadius: 8, border: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 8 }}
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
                    )}

                    {/* Why Conclave knows this (Provenance Evidence) */}
                    <section>
                      <div className="lbl" style={{ fontWeight: 600, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
                        <Eye size={13} /> Why Conclave saved this ({detail.evidence.length})
                      </div>
                      {detail.evidence.length === 0 ? (
                        <div className="lbl">No provenance records.</div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {detail.evidence.slice(0, 8).map((ev) => (
                            <div
                              key={ev.evidence_id}
                              style={{ padding: 8, borderRadius: 8, background: "var(--bg)", fontSize: 12.5 }}
                            >
                              <div className="lbl" style={{ marginBottom: 2 }}>
                                {ev.kind} · {ev.speaker_name || ev.speaker_id || "system"}
                                {ev.space_name ? ` · ${ev.space_name}` : ""} · {dateTime(ev.created_at)}
                              </div>
                              {ev.quote && <div>“{ev.quote}”</div>}
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Version history */}
                    {detail.versions.length > 1 && (
                      <details>
                        <summary className="lbl" style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
                          <Clock size={12} /> Version history ({detail.versions.length})
                        </summary>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                          {detail.versions.map((v) => (
                            <div key={v.version_id} style={{ padding: 8, borderRadius: 8, background: "var(--bg)", fontSize: 12 }}>
                              <div className="lbl">
                                v{v.version} · {v.edited_by_name || v.edited_by} · {v.change_note} · {dateTime(v.created_at)}
                              </div>
                              <div style={{ marginTop: 3 }}>{v.body}</div>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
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

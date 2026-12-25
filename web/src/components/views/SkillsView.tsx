import {
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import {
  api,
  getCachedSkills,
  getCacheEpoch,
  setCachedSkills,
  type Division,
  type Person,
  type Skill,
  type SkillParam,
  type Space,
} from "@/lib/api";
import { Badge, Button } from "../ui/primitives";

type SkillsViewProps = {
  me: Person;
  spaces: Space[];
  focusSkillId?: string;
  onOpenSpace: (spaceId: string) => void;
};

const EMPTY_FORM = {
  slug: "",
  name: "",
  description: "",
  kind: "skill" as "skill" | "template",
  scope: "personal" as "personal" | "division" | "global",
  division_id: "",
  preferred_role: "lead" as "lead" | "analyst" | "researcher" | "reviewer",
  instructions: "",
  tags: "",
  enabled: true,
  parameters: [] as SkillParam[],
};

export function SkillsView({ me, spaces, focusSkillId, onOpenSpace }: SkillsViewProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [highlightedSkillId, setHighlightedSkillId] = useState<string | null>(null);
  const [skills, setSkills] = useState<Skill[]>(() => getCachedSkills() ?? []);
  const [divisions, setDivisions] = useState<Division[]>([]);
  const [loading, setLoading] = useState(!getCachedSkills());
  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"all" | "global" | "division" | "personal">("all");
  const [kindFilter, setKindFilter] = useState<"all" | "skill" | "template">("all");

  // Create / Edit modal
  const [editModal, setEditModal] = useState<{ editing?: Skill } | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Run modal
  const [runModal, setRunModal] = useState<Skill | null>(null);
  const [runSpaceId, setRunSpaceId] = useState("");
  const [runValues, setRunValues] = useState<Record<string, string>>({});
  const [runExtra, setRunExtra] = useState("");
  const [running, setRunning] = useState(false);

  const roles = me.roles ?? [];
  const isPlatform = roles.some((r) => r.role === "platform_admin");
  const adminDivisions = roles
    .filter((r) => r.role === "division_admin")
    .map((r) => r.scope_id);

  const memberSpaces = useMemo(
    () => spaces.filter((s) => s.member && !s.archived_at),
    [spaces],
  );

  const load = async () => {
    const ep = getCacheEpoch();
    try {
      const [list, divs] = await Promise.all([
        api.skills(undefined, true),
        api.divisions().catch(() => []),
      ]);
      setSkills(list);
      setDivisions(divs);
      setCachedSkills(list, ep);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!focusSkillId || !skills.some((s) => s.skill_id === focusSkillId)) return;
    setHighlightedSkillId(focusSkillId);
    const el = gridRef.current?.querySelector<HTMLElement>(
      `[data-skill-id="${CSS.escape(focusSkillId)}"]`,
    );
    el?.scrollIntoView({ block: "center" });
    const timer = window.setTimeout(() => setHighlightedSkillId(null), 3500);
    return () => window.clearTimeout(timer);
  }, [focusSkillId, skills]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return skills.filter((s) => {
      if (scopeFilter !== "all" && s.scope !== scopeFilter) return false;
      if (kindFilter !== "all" && s.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [skills, search, scopeFilter, kindFilter]);

  const openCreate = () => {
    setForm({
      ...EMPTY_FORM,
      division_id: adminDivisions[0] ?? divisions[0]?.division_id ?? "",
    });
    setEditModal({});
  };

  const openEdit = (sk: Skill) => {
    setForm({
      slug: sk.slug,
      name: sk.name,
      description: sk.description,
      kind: sk.kind,
      scope: sk.scope,
      division_id: sk.division_id ?? "",
      preferred_role: sk.preferred_role,
      instructions: sk.instructions,
      tags: sk.tags.join(", "),
      enabled: sk.enabled,
      parameters: sk.parameters.map((p) => ({ ...p })),
    });
    setEditModal({ editing: sk });
  };

  const saveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.instructions.trim() || saving) return;
    setSaving(true);
    try {
      const payload = {
        slug: form.slug.trim() || form.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        name: form.name.trim(),
        description: form.description.trim(),
        kind: form.kind,
        scope: form.scope,
        division_id: form.scope === "division" ? form.division_id || null : null,
        preferred_role: form.preferred_role,
        instructions: form.instructions.trim(),
        tags: form.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        enabled: form.enabled,
        parameters: form.parameters.filter((p) => p.name.trim()),
      };
      if (editModal?.editing) {
        await api.patchSkill(editModal.editing.skill_id, payload);
        toast.success(`Updated /${payload.slug}`);
      } else {
        await api.createSkill(payload);
        toast.success(`Created /${payload.slug}`);
      }
      setEditModal(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not save skill");
    } finally {
      setSaving(false);
    }
  };

  const deleteSkill = async (sk: Skill) => {
    if (!(await confirmDialog({ title: `Delete skill /${sk.slug}?`, confirm: "Delete", danger: true }))) return;
    try {
      await api.deleteSkill(sk.skill_id);
      toast.success(`Deleted /${sk.slug}`);
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete skill");
    }
  };

  const openRun = (sk: Skill) => {
    const defaults: Record<string, string> = {};
    for (const p of sk.parameters) defaults[p.name] = p.default ?? "";
    setRunValues(defaults);
    setRunExtra("");
    setRunSpaceId(memberSpaces[0]?.space_id ?? "");
    setRunModal(sk);
  };

  const executeRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!runModal || !runSpaceId || running) return;
    setRunning(true);
    try {
      await api.runSkill(runModal.skill_id, {
        space_id: runSpaceId,
        values: runValues,
        extra_note: runExtra.trim() || undefined,
      });
      toast.success(`Started /${runModal.slug}`);
      const target = runSpaceId;
      setRunModal(null);
      onOpenSpace(target);
    } catch (err) {
      toast.error((err as Error).message || "Could not run skill");
    } finally {
      setRunning(false);
    }
  };

  const addParam = () => {
    setForm((f) => ({
      ...f,
      parameters: [
        ...f.parameters,
        { name: "", label: "", type: "text", required: false, placeholder: "" },
      ],
    }));
  };

  return (
    <div className="page-view" data-testid="conclave-skills-view">
      <div className="page-inner">
        <header className="page-head head">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Wand2 size={18} />
              <h1>Skills &amp; Prompt Templates</h1>
            </div>
            <p className="lbl" style={{ margin: "4px 0 0" }}>
              Reusable slash commands (<code>/slug</code>) that standardize multi-step agent
              workflows across your team.
            </p>
          </div>
          <Button variant="accent" onClick={openCreate}>
            <Plus size={14} /> New skill
          </Button>
        </header>

        {/* Search & filter bar */}
        <div className="filter-bar">
          <div className="search-field">
            <Search size={14} className="text-muted-foreground" />
            <input
              aria-label="Search skills"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search skills by name, /slug, or tag…"
            />
          </div>
          <select
            aria-label="Filter by scope"
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as any)}
            className="version-select"
          >
            <option value="all">All scopes</option>
            <option value="global">Global</option>
            <option value="division">Division</option>
            <option value="personal">Personal</option>
          </select>
          <select
            aria-label="Filter by kind"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as any)}
            className="version-select"
          >
            <option value="all">Skills &amp; templates</option>
            <option value="skill">Skills</option>
            <option value="template">Templates</option>
          </select>
        </div>

        {loading && !skills.length && <div className="lbl">Loading skills…</div>}

        {!loading && filtered.length === 0 && (
          <div className="empty-card">
            <Wand2 size={24} className="text-muted-foreground" />
            <strong>No matching skills</strong>
            <span className="lbl">Create a reusable skill or adjust your filters.</span>
          </div>
        )}

        <div ref={gridRef} className="cards-grid">
          {filtered.map((sk) => (
            <div
              key={sk.skill_id}
              data-skill-id={sk.skill_id}
              data-highlighted={highlightedSkillId === sk.skill_id ? "true" : undefined}
              className={highlightedSkillId === sk.skill_id ? "skill-card is-search-focus" : "skill-card"}
            >
              <div className="skill-card-head">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <code style={{ fontWeight: 600, color: "var(--accent-ink)" }}>
                      /{sk.slug}
                    </code>
                    <Badge variant="outline">{sk.scope}</Badge>
                    <Badge variant="secondary">@{sk.preferred_role}</Badge>
                    {!sk.enabled && <Badge variant="warning">Disabled</Badge>}
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 14, marginTop: 4 }}>
                    {sk.name}
                  </div>
                </div>
              </div>

              {sk.description && (
                <p className="lbl" style={{ margin: "6px 0 0", lineHeight: 1.45 }}>
                  {sk.description}
                </p>
              )}

              {sk.parameters.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 8 }}>
                  {sk.parameters.map((p) => (
                    <Badge key={p.name} variant="outline">
                      {p.name}
                      {p.required ? "*" : ""} ({p.type})
                    </Badge>
                  ))}
                </div>
              )}

              <div className="skill-card-foot">
                <Button
                  size="sm"
                  variant="accent"
                  disabled={!sk.enabled || memberSpaces.length === 0}
                  onClick={() => openRun(sk)}
                >
                  <Play size={12} /> Run
                </Button>
                {sk.can_manage && (
                  <div style={{ display: "flex", gap: 4 }}>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(sk)}>
                      <Pencil size={12} /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void deleteSkill(sk)}
                    >
                      <Trash2 size={12} />
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Create / Edit modal */}
      {editModal && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Skill editor"
          onClick={() => setEditModal(null)}
        >
          <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 16 }}>
                {editModal.editing ? `Edit /${editModal.editing.slug}` : "Create Skill"}
              </h2>
              <Button size="icon" variant="ghost" onClick={() => setEditModal(null)}>
                <X size={15} />
              </Button>
            </div>
            <form onSubmit={(e) => void saveSkill(e)} className="modal-form">
              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Name *</span>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Credit Risk Teardown"
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Slash slug *</span>
                  <input
                    required
                    value={form.slug}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""),
                      }))
                    }
                    placeholder="credit-teardown"
                  />
                </label>
              </div>

              <label className="form-field">
                <span className="lbl">Description</span>
                <input
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Short summary shown in autocomplete"
                />
              </label>

              <div className="form-row-3">
                <label className="form-field">
                  <span className="lbl">Scope</span>
                  <select
                    value={form.scope}
                    onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value as any }))}
                  >
                    <option value="personal">Personal</option>
                    {(isPlatform || adminDivisions.length > 0) && (
                      <option value="division">Division</option>
                    )}
                    {isPlatform && <option value="global">Global</option>}
                  </select>
                </label>
                <label className="form-field">
                  <span className="lbl">Kind</span>
                  <select
                    value={form.kind}
                    onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as any }))}
                  >
                    <option value="skill">Skill</option>
                    <option value="template">Template</option>
                  </select>
                </label>
                <label className="form-field">
                  <span className="lbl">Preferred agent</span>
                  <select
                    value={form.preferred_role}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, preferred_role: e.target.value as any }))
                    }
                  >
                    <option value="lead">@lead</option>
                    <option value="analyst">@analyst</option>
                    <option value="researcher">@researcher</option>
                    <option value="reviewer">@reviewer</option>
                  </select>
                </label>
              </div>

              {form.scope === "division" && (
                <label className="form-field">
                  <span className="lbl">Division</span>
                  <select
                    value={form.division_id}
                    onChange={(e) => setForm((f) => ({ ...f, division_id: e.target.value }))}
                  >
                    {divisions.map((d) => (
                      <option key={d.division_id} value={d.division_id}>
                        {d.display_name} ({d.division_id})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="form-field">
                <span className="lbl">
                  Agent instructions * (reference parameters with <code>{"{{param}}"}</code>)
                </span>
                <textarea
                  rows={5}
                  required
                  value={form.instructions}
                  onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
                  placeholder="Analyze {{ticker}} focusing on covenant headroom, maturity wall, and EBITDA sensitivity…"
                />
              </label>

              {/* Parameters builder */}
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 6,
                  }}
                >
                  <span className="lbl">Typed parameters ({form.parameters.length})</span>
                  <Button size="sm" variant="outline" onClick={addParam}>
                    <Plus size={12} /> Add parameter
                  </Button>
                </div>
                {form.parameters.map((p, idx) => (
                  <div key={idx} className="param-builder-row">
                    <input
                      value={p.name}
                      placeholder="key (e.g. ticker)"
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          parameters: f.parameters.map((x, i) =>
                            i === idx ? { ...x, name: e.target.value } : x,
                          ),
                        }))
                      }
                    />
                    <input
                      value={p.label}
                      placeholder="Label"
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          parameters: f.parameters.map((x, i) =>
                            i === idx ? { ...x, label: e.target.value } : x,
                          ),
                        }))
                      }
                    />
                    <select
                      value={p.type}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          parameters: f.parameters.map((x, i) =>
                            i === idx ? { ...x, type: e.target.value as any } : x,
                          ),
                        }))
                      }
                    >
                      <option value="text">text</option>
                      <option value="number">number</option>
                      <option value="select">select</option>
                    </select>
                    <label className="lbl" style={{ display: "inline-flex", gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(p.required)}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            parameters: f.parameters.map((x, i) =>
                              i === idx ? { ...x, required: e.target.checked } : x,
                            ),
                          }))
                        }
                      />
                      Req
                    </label>
                    <button
                      type="button"
                      className="icon-tiny"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          parameters: f.parameters.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Tags (comma-separated)</span>
                  <input
                    value={form.tags}
                    onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))}
                    placeholder="credit, memo, quarterly"
                  />
                </label>
                <label
                  className="lbl"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 18 }}
                >
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
                  />
                  Enabled in composer autocomplete
                </label>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <Button variant="outline" onClick={() => setEditModal(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="accent" disabled={saving}>
                  {saving ? "Saving…" : "Save skill"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Run skill modal */}
      {runModal && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Run skill"
          onClick={() => setRunModal(null)}
        >
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 10,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 16 }}>
                Run /{runModal.slug} · {runModal.name}
              </h2>
              <Button size="icon" variant="ghost" onClick={() => setRunModal(null)}>
                <X size={15} />
              </Button>
            </div>
            <form onSubmit={(e) => void executeRun(e)} className="modal-form">
              <label className="form-field">
                <span className="lbl">Target space *</span>
                <select
                  required
                  value={runSpaceId}
                  onChange={(e) => setRunSpaceId(e.target.value)}
                >
                  {memberSpaces.map((s) => (
                    <option key={s.space_id} value={s.space_id}>
                      {s.name} ({s.kind})
                    </option>
                  ))}
                </select>
              </label>

              {runModal.parameters.map((p) => (
                <label key={p.name} className="form-field">
                  <span className="lbl">
                    {p.label || p.name}
                    {p.required ? " *" : ""}
                  </span>
                  {p.type === "select" && p.options?.length ? (
                    <select
                      required={p.required}
                      value={runValues[p.name] ?? ""}
                      onChange={(e) =>
                        setRunValues((v) => ({ ...v, [p.name]: e.target.value }))
                      }
                    >
                      <option value="">Choose…</option>
                      {p.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={p.type === "number" ? "number" : "text"}
                      required={p.required}
                      placeholder={p.placeholder ?? ""}
                      value={runValues[p.name] ?? ""}
                      onChange={(e) =>
                        setRunValues((v) => ({ ...v, [p.name]: e.target.value }))
                      }
                    />
                  )}
                </label>
              ))}

              <label className="form-field">
                <span className="lbl">Extra instruction (optional)</span>
                <textarea
                  rows={2}
                  value={runExtra}
                  onChange={(e) => setRunExtra(e.target.value)}
                  placeholder="Additional context for this run…"
                />
              </label>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <Button variant="outline" onClick={() => setRunModal(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="accent" disabled={running || !runSpaceId}>
                  <Play size={13} />
                  {running ? "Starting…" : "Run in space"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

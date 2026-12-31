import { Plus, Search, Trash2, Wand2, X } from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import { modeLabel } from "@/lib/agent-modes";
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
import { can, divisionsWith } from "@/lib/access";
import { Button } from "../ui/primitives";
import { Modal } from "../ui/Modal";
import { ModeSelect } from "../ui/ModeSelect";
import { Page } from "../ui/Page";

type SkillsViewProps = {
  me: Person;
  spaces: Space[];
  focusSkillId?: string;
  onUseSkill: (skill: Skill, spaceId: string) => void;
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

function useSkillEditor(
  adminDivisions: string[],
  memberSpaces: Space[],
  divisions: Division[],
  load: () => Promise<void>,
) {
  const [editModal, setEditModal] = useState<{ editing?: Skill } | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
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
  const [saving, setSaving] = useState(false);
  const saveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.instructions.trim() || saving) return;
    setSaving(true);
    try {
      const payload = {
        slug:
          form.slug.trim() ||
          form.name
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-"),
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
    if (!(await confirmDialog({ title: `Delete skill /${sk.slug}?`, confirm: "Delete", danger: true })))
      return;
    try {
      await api.deleteSkill(sk.skill_id);
      toast.success(`Deleted /${sk.slug}`);
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete skill");
    }
  };
  const spacesFor = (sk: Skill) =>
    memberSpaces.filter(
      (s) =>
        sk.scope === "global" ||
        (sk.scope === "personal"
          ? s.kind === "personal"
          : s.kind === "division" && s.division_id === sk.division_id),
    );
  return {
    editModal,
    setEditModal,
    form,
    setForm,
    openCreate,
    openEdit,
    saving,
    saveSkill,
    deleteSkill,
    spacesFor,
  };
}

type SkillFiltersProps = {
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  scopeFilter: "personal" | "division" | "all" | "global";
  setScopeFilter: Dispatch<SetStateAction<"personal" | "division" | "all" | "global">>;
  kindFilter: "skill" | "template" | "all";
  setKindFilter: Dispatch<SetStateAction<"skill" | "template" | "all">>;
};

function SkillFilters({
  search,
  setSearch,
  scopeFilter,
  setScopeFilter,
  kindFilter,
  setKindFilter,
}: SkillFiltersProps) {
  return (
    <div className="page-filters">
      <div className="page-search">
        <Search size={14} />
        <input
          aria-label="Search skills"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search skills"
        />
      </div>
      <div className="at-end">
        <select
          aria-label="Filter by scope"
          value={scopeFilter}
          onChange={(e) => setScopeFilter(e.target.value as any)}
          className="version-select"
        >
          <option value="all">Everyone&apos;s</option>
          <option value="global">Company</option>
          <option value="division">Division</option>
          <option value="personal">Mine</option>
        </select>
        <select
          aria-label="Filter by kind"
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as any)}
          className="version-select"
        >
          <option value="all">All kinds</option>
          <option value="skill">Skills</option>
          <option value="template">Templates</option>
        </select>
      </div>
    </div>
  );
}

type SkillCardsProps = {
  gridRef: RefObject<HTMLDivElement | null>;
  highlightedSkillId: string | null;
  filtered: Skill[];
  openEdit: (sk: Skill) => void;
  deleteSkill: (sk: Skill) => Promise<void>;
  spacesFor: (sk: Skill) => Space[];
  openUse: (sk: Skill) => void;
};

function SkillCards({
  gridRef,
  highlightedSkillId,
  filtered,
  openEdit,
  deleteSkill,
  spacesFor,
  openUse,
}: SkillCardsProps) {
  return (
    <div ref={gridRef} className="cards-grid">
      {filtered.map((sk) => (
        <div
          key={sk.skill_id}
          data-skill-id={sk.skill_id}
          data-highlighted={highlightedSkillId === sk.skill_id ? "true" : undefined}
          className={highlightedSkillId === sk.skill_id ? "skill-card is-search-focus" : "skill-card"}
        >
          <div className="skill-card-title">{sk.name}</div>
          <div className="skill-card-meta">
            <code>/{sk.slug}</code>
            {[
              sk.scope !== "global" && sk.scope,
              sk.preferred_role !== "lead" && modeLabel(sk.preferred_role),
              !sk.enabled && "Off",
            ]
              .filter(Boolean)
              .map((t) => (
                <span key={String(t)}>{t}</span>
              ))}
          </div>
          {sk.agent_made_for && (
            <p className="skill-card-asks">
              Written by an agent for {sk.agent_made_for}.{!sk.enabled && " Read it before you turn it on."}
            </p>
          )}
          {sk.description && <p className="skill-card-desc">{sk.description}</p>}
          {sk.parameters.length > 0 && (
            <p className="skill-card-asks">
              Asks for {sk.parameters.map((p) => (p.required ? p.name : `${p.name} (optional)`)).join(", ")}
            </p>
          )}

          <div className="skill-card-foot">
            <Button
              size="sm"
              variant="outline"
              disabled={!sk.enabled || spacesFor(sk).length === 0}
              title={
                sk.enabled && spacesFor(sk).length === 0
                  ? "You have no open space where this skill can be used"
                  : undefined
              }
              onClick={() => openUse(sk)}
            >
              Use
            </Button>
            {sk.can_manage && (
              <div style={{ display: "flex", gap: 4 }}>
                <Button size="sm" variant="ghost" onClick={() => openEdit(sk)}>
                  {sk.agent_made_for && !sk.enabled ? "Review" : "Edit"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void deleteSkill(sk)}>
                  <Trash2 size={12} />
                </Button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

type SkillEditorPanelProps = {
  isPlatform: boolean;
  adminDivisions: string[];
  divisions: Division[];
  editModal: { editing?: Skill };
  setEditModal: Dispatch<SetStateAction<{ editing?: Skill } | null>>;
  form: typeof EMPTY_FORM;
  setForm: Dispatch<SetStateAction<typeof EMPTY_FORM>>;
  saving: boolean;
  saveSkill: (e: React.FormEvent) => Promise<void>;
  addParam: () => void;
};

type SkillNameFieldsProps = { form: typeof EMPTY_FORM; setForm: Dispatch<SetStateAction<typeof EMPTY_FORM>> };

function SkillNameFields({ form, setForm }: SkillNameFieldsProps) {
  return (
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
  );
}

type SkillScopeFieldsProps = {
  isPlatform: boolean;
  adminDivisions: string[];
  form: typeof EMPTY_FORM;
  setForm: Dispatch<SetStateAction<typeof EMPTY_FORM>>;
};

function SkillScopeFields({ isPlatform, adminDivisions, form, setForm }: SkillScopeFieldsProps) {
  return (
    <div className="form-row-3">
      <label className="form-field">
        <span className="lbl">Scope</span>
        <select value={form.scope} onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value as any }))}>
          <option value="personal">Personal</option>
          {(isPlatform || adminDivisions.length > 0) && <option value="division">Division</option>}
          {isPlatform && <option value="global">Global</option>}
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Kind</span>
        <select value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as any }))}>
          <option value="skill">Skill</option>
          <option value="template">Template</option>
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Agent mode</span>
        <ModeSelect
          value={form.preferred_role}
          onChange={(preferred_role) => setForm((f) => ({ ...f, preferred_role }))}
        />
      </label>
    </div>
  );
}

type SkillParametersEditorProps = {
  form: typeof EMPTY_FORM;
  setForm: Dispatch<SetStateAction<typeof EMPTY_FORM>>;
  addParam: () => void;
};

function SkillParametersEditor({ form, setForm, addParam }: SkillParametersEditorProps) {
  return (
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
                parameters: f.parameters.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
              }))
            }
          />
          <input
            value={p.label}
            placeholder="Label"
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                parameters: f.parameters.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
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
  );
}

function SkillEditorPanel({
  isPlatform,
  adminDivisions,
  divisions,
  editModal,
  setEditModal,
  form,
  setForm,
  saving,
  saveSkill,
  addParam,
}: SkillEditorPanelProps) {
  return (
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
          <SkillNameFields form={form} setForm={setForm} />

          <label className="form-field">
            <span className="lbl">Description</span>
            <input
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Short summary shown in autocomplete"
            />
          </label>

          <SkillScopeFields
            isPlatform={isPlatform}
            adminDivisions={adminDivisions}
            form={form}
            setForm={setForm}
          />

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

          <SkillParametersEditor form={form} setForm={setForm} addParam={addParam} />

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
  );
}

type UseSkillModalProps = {
  spacesFor: (sk: Skill) => Space[];
  useModal: Skill | null;
  setUseModal: Dispatch<SetStateAction<Skill | null>>;
  useSpaceId: string;
  setUseSpaceId: Dispatch<SetStateAction<string>>;
  goToSpace: (e: React.FormEvent) => void;
};

function UseSkillModal({
  spacesFor,
  useModal,
  setUseModal,
  useSpaceId,
  setUseSpaceId,
  goToSpace,
}: UseSkillModalProps) {
  return (
    <Modal
      open={Boolean(useModal)}
      onOpenChange={(open) => !open && setUseModal(null)}
      title={useModal ? `Use /${useModal.slug}` : "Use skill"}
      formId="skill-use-form"
      onSubmit={goToSpace}
      footer={
        <>
          <Button variant="outline" onClick={() => setUseModal(null)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={!useSpaceId}>
            Continue
          </Button>
        </>
      }
    >
      <label className="form-field">
        <span className="lbl">Which space?</span>
        <select required value={useSpaceId} onChange={(e) => setUseSpaceId(e.target.value)}>
          {useModal &&
            spacesFor(useModal).map((s) => (
              <option key={s.space_id} value={s.space_id}>
                {s.name} ({s.kind})
              </option>
            ))}
        </select>
      </label>
      <p className="lbl">You can add details there before you send it.</p>
    </Modal>
  );
}

export function SkillsView({ me, spaces, focusSkillId, onUseSkill }: SkillsViewProps) {
  const isPlatform = can(me, "skills.manage");
  const adminDivisions = divisionsWith(me, "skills.manage");
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [skills, setSkills] = useState<Skill[]>(() => getCachedSkills() ?? []);
  const [divisions, setDivisions] = useState<Division[]>([]);
  const [loading, setLoading] = useState(!getCachedSkills());
  const load = async () => {
    const ep = getCacheEpoch();
    try {
      const [list, divs] = await Promise.all([api.skills(undefined, true), api.divisions().catch(() => [])]);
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
  const gridRef = useRef<HTMLDivElement>(null);
  const [highlightedSkillId, setHighlightedSkillId] = useState<string | null>(null);
  useEffect(() => {
    if (!focusSkillId || !skills.some((s) => s.skill_id === focusSkillId)) return;
    setHighlightedSkillId(focusSkillId);
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-skill-id="${CSS.escape(focusSkillId)}"]`);
    el?.scrollIntoView({ block: "center" });
    const timer = window.setTimeout(() => setHighlightedSkillId(null), 3500);
    return () => window.clearTimeout(timer);
  }, [focusSkillId, skills]);
  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"all" | "global" | "division" | "personal">("all");
  const [kindFilter, setKindFilter] = useState<"all" | "skill" | "template">("all");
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
  const {
    editModal,
    setEditModal,
    form,
    setForm,
    openCreate,
    openEdit,
    saving,
    saveSkill,
    deleteSkill,
    spacesFor,
  } = useSkillEditor(adminDivisions, memberSpaces, divisions, load);
  const [useModal, setUseModal] = useState<Skill | null>(null);
  const [useSpaceId, setUseSpaceId] = useState("");
  const openUse = (sk: Skill) => {
    setUseSpaceId(spacesFor(sk)[0]?.space_id ?? "");
    setUseModal(sk);
  };
  const goToSpace = (e: React.FormEvent) => {
    e.preventDefault();
    if (!useModal || !useSpaceId) return;
    setUseModal(null);
    onUseSkill(useModal, useSpaceId);
  };
  const addParam = () => {
    setForm((f) => ({
      ...f,
      parameters: [...f.parameters, { name: "", label: "", type: "text", required: false, placeholder: "" }],
    }));
  };
  return (
    <Page
      hub="skills"
      testId="conclave-skills-view"
      actions={
        <Button variant="accent" onClick={openCreate}>
          <Plus size={14} /> New skill
        </Button>
      }
    >
      <SkillFilters
        search={search}
        setSearch={setSearch}
        scopeFilter={scopeFilter}
        setScopeFilter={setScopeFilter}
        kindFilter={kindFilter}
        setKindFilter={setKindFilter}
      />

      {loading && !skills.length && <div className="lbl">Loading skills…</div>}

      {!loading && filtered.length === 0 && (
        <div className="page-empty">
          <Wand2 size={22} />
          <h2>{skills.length ? "No matching skills" : "No skills yet"}</h2>
          <p>A skill is a request you save once and use again with a slash in any chat.</p>
        </div>
      )}

      <SkillCards
        gridRef={gridRef}
        highlightedSkillId={highlightedSkillId}
        filtered={filtered}
        openEdit={openEdit}
        deleteSkill={deleteSkill}
        spacesFor={spacesFor}
        openUse={openUse}
      />

      {editModal && (
        <SkillEditorPanel
          isPlatform={isPlatform}
          adminDivisions={adminDivisions}
          divisions={divisions}
          editModal={editModal}
          setEditModal={setEditModal}
          form={form}
          setForm={setForm}
          saving={saving}
          saveSkill={saveSkill}
          addParam={addParam}
        />
      )}

      <UseSkillModal
        spacesFor={spacesFor}
        useModal={useModal}
        setUseModal={setUseModal}
        useSpaceId={useSpaceId}
        setUseSpaceId={setUseSpaceId}
        goToSpace={goToSpace}
      />
    </Page>
  );
}

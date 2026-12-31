import { Plus, Wand2 } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";

import {
  api,
  getCachedSkills,
  getCacheEpoch,
  setCachedSkills,
  type Division,
  type Person,
  type Skill,
  type Space,
} from "@/lib/api";
import { can, divisionsWith } from "@/lib/account/access";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { Page } from "../ui/Page";
import { useSkillEditor } from "./useSkillEditor";
import { SkillFilters } from "./SkillFilters";
import { SkillCards } from "./SkillCards";
import { SkillEditorPanel } from "./SkillEditorPanel";

type SkillsViewProps = {
  me: Person;
  spaces: Space[];
  focusSkillId?: string;
  onUseSkill: (skill: Skill, spaceId: string) => void;
};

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

function useSkillLibrary(
  spaces: Space[],
  focusSkillId: string | undefined,
  onUseSkill: (skill: Skill, spaceId: string) => void,
  adminDivisions: string[],
) {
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
  const skillEditor = useSkillEditor(adminDivisions, memberSpaces, divisions, load);
  const { setForm, spacesFor } = skillEditor;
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
  return {
    skills,
    divisions,
    loading,
    gridRef,
    highlightedSkillId,
    search,
    setSearch,
    scopeFilter,
    setScopeFilter,
    kindFilter,
    setKindFilter,
    filtered,
    skillEditor,
    useModal,
    setUseModal,
    useSpaceId,
    setUseSpaceId,
    openUse,
    goToSpace,
    addParam,
  };
}

export function SkillsView({ me, spaces, focusSkillId, onUseSkill }: SkillsViewProps) {
  const isPlatform = can(me, "skills.manage");
  const adminDivisions = divisionsWith(me, "skills.manage");
  const {
    skills,
    divisions,
    loading,
    gridRef,
    highlightedSkillId,
    search,
    setSearch,
    scopeFilter,
    setScopeFilter,
    kindFilter,
    setKindFilter,
    filtered,
    skillEditor,
    useModal,
    setUseModal,
    useSpaceId,
    setUseSpaceId,
    openUse,
    goToSpace,
    addParam,
  } = useSkillLibrary(spaces, focusSkillId, onUseSkill, adminDivisions);
  const { editModal, openCreate, spacesFor } = skillEditor;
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
        skillEditor={skillEditor}
        openUse={openUse}
      />

      {editModal && (
        <SkillEditorPanel
          isPlatform={isPlatform}
          adminDivisions={adminDivisions}
          divisions={divisions}
          editModal={editModal}
          skillEditor={skillEditor}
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

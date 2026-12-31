import { Building2 } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";

import { api, type Division, type DivisionChoices, type PlatformConfig, type Space } from "@/lib/api";
import { useToolCatalog } from "../pickers/useToolCatalog";
import { AdminFilterBar } from "../shared/AdminPrimitives";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import type { DivisionForm, Mode } from "./divisions-types";
import { divisionForm } from "./divisions-helpers";
import { useDivisionActions } from "./useDivisionActions";
import { DivisionList } from "./DivisionList";
import { EditDivisionModal } from "./EditDivisionModal";
import { NewSpaceModal } from "./NewSpaceModal";
import { DivisionJoinersModal } from "./DivisionJoinersModal";
import { useAdmissionPreview } from "./useAdmissionPreview";
import type { CatalogServer } from "@/lib/agents/tool-choice";
import type { AdmissionPreview, DivisionGroup } from "@/lib/api/types/people";

type AdminDivisionsTabProps = {
  divisions: Division[];
  divisionSpaces: Space[];
  settingsIn: string[];
  spacesIn: string[];
  manageIn: string[];
  mayRelax: boolean;
  platform?: PlatformConfig;
  onChanged: () => void;
};

function usePeoplePicker(openId: string | null) {
  const [choices, setChoices] = useState<{ of: string; from: DivisionChoices | null } | null>(null);
  useEffect(() => {
    if (!openId) return;
    let current = true;
    setChoices(null);
    api
      .divisionChoices(openId)
      .then((from) => current && setChoices({ of: openId, from }))
      .catch(() => current && setChoices({ of: openId, from: null }));
    return () => {
      current = false;
    };
  }, [openId]);
  const pick = choices?.of === openId ? choices.from : null;
  const pickFailed = choices !== null && choices.from === null;
  return { pick, pickFailed };
}

type DivisionFilterBarProps = {
  modeFilter: "per_person" | "strict" | "all";
  setModeFilter: Dispatch<SetStateAction<"per_person" | "strict" | "all">>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
};

function DivisionFilterBar({ modeFilter, setModeFilter, search, setSearch }: DivisionFilterBarProps) {
  return (
    <AdminFilterBar
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search divisions, groups or rooms…"
      searchAriaLabel="Search divisions and rooms"
      filters={
        <select
          className="admin-select-compact"
          aria-label="Filter by reading rule"
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as typeof modeFilter)}
        >
          <option value="all">Every reading rule</option>
          <option value="per_person">Standard reading</option>
          <option value="strict">Strict reading</option>
        </select>
      }
    />
  );
}

type DivisionListSectionProps = {
  props: AdminDivisionsTabProps;
  servers: CatalogServer[] | null;
  setAdmSpace: Dispatch<SetStateAction<Space | null>>;
  setEditDiv: Dispatch<SetStateAction<Division | null>>;
  setCreateSpaceDiv: Dispatch<SetStateAction<Division | null>>;
  firmStrict: boolean;
  filteredDivisions: Division[];
  setDivChanged: Dispatch<SetStateAction<boolean>>;
  setDivForm: Dispatch<SetStateAction<DivisionForm>>;
  setSpaceForm: Dispatch<
    SetStateAction<{ name: string; admission: string[][]; barriers: string[]; label_mode: Mode }>
  >;
  setAdm: Dispatch<SetStateAction<{ rule: string[][]; mode: Mode }>>;
  setAdmPreview: Dispatch<SetStateAction<AdmissionPreview | null>>;
};

function DivisionListSection({
  props,
  servers,
  setAdmSpace,
  setEditDiv,
  setCreateSpaceDiv,
  firmStrict,
  filteredDivisions,
  setDivChanged,
  setDivForm,
  setSpaceForm,
  setAdm,
  setAdmPreview,
}: DivisionListSectionProps) {
  const { divisionSpaces, settingsIn, spacesIn } = props;
  return (
    <DivisionList
      divisionSpaces={divisionSpaces}
      settingsIn={settingsIn}
      spacesIn={spacesIn}
      servers={servers}
      setEditDiv={setEditDiv}
      setCreateSpaceDiv={setCreateSpaceDiv}
      setAdmSpace={setAdmSpace}
      firmStrict={firmStrict}
      filteredDivisions={filteredDivisions}
      setDivForm={setDivForm}
      setDivChanged={setDivChanged}
      setSpaceForm={setSpaceForm}
      setAdm={setAdm}
      setAdmPreview={setAdmPreview}
    />
  );
}

type EditDivisionSectionProps = {
  props: AdminDivisionsTabProps;
  noCatalog: boolean;
  servers: CatalogServer[] | null;
  editDiv: Division | null;
  setEditDiv: Dispatch<SetStateAction<Division | null>>;
  peoplePicker: ReturnType<typeof usePeoplePicker>;
  firmStrict: boolean;
  divChanged: boolean;
  divForm: DivisionForm;
  setDivForm: Dispatch<SetStateAction<DivisionForm>>;
  divisionActions: ReturnType<typeof useDivisionActions>;
};

function EditDivisionSection({
  props,
  noCatalog,
  servers,
  editDiv,
  setEditDiv,
  peoplePicker,
  firmStrict,
  divChanged,
  divForm,
  setDivForm,
  divisionActions,
}: EditDivisionSectionProps) {
  const { manageIn, mayRelax, platform } = props;
  const { pick, pickFailed } = peoplePicker;
  const { savingDiv, saveDiv } = divisionActions;
  return (
    <EditDivisionModal
      manageIn={manageIn}
      mayRelax={mayRelax}
      platform={platform}
      noCatalog={noCatalog}
      servers={servers}
      editDiv={editDiv}
      setEditDiv={setEditDiv}
      pick={pick}
      pickFailed={pickFailed}
      firmStrict={firmStrict}
      divForm={divForm}
      setDivForm={setDivForm}
      divChanged={divChanged}
      savingDiv={savingDiv}
      saveDiv={saveDiv}
    />
  );
}

function useDivisionFilter(divisions: Division[], divisionSpaces: Space[]) {
  const [modeFilter, setModeFilter] = useState<"all" | "per_person" | "strict">("all");
  const [search, setSearch] = useState("");
  const filteredDivisions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return divisions.filter((d) => {
      if (modeFilter !== "all" && d.label_mode !== modeFilter) return false;
      if (!q) return true;
      const divSpaces = divisionSpaces.filter((s) => s.division_id === d.division_id);
      return [d.display_name, d.division_id, ...d.group_ids, ...divSpaces.map((s) => s.name)].some((s) =>
        s.toLowerCase().includes(q),
      );
    });
  }, [divisions, divisionSpaces, search, modeFilter]);
  return { modeFilter, setModeFilter, search, setSearch, filteredDivisions };
}

type DivisionDialogsProps = {
  props: AdminDivisionsTabProps;
  noCatalog: boolean;
  servers: CatalogServer[] | null;
  admSpace: Space | null;
  setAdmSpace: Dispatch<SetStateAction<Space | null>>;
  editDiv: Division | null;
  setEditDiv: Dispatch<SetStateAction<Division | null>>;
  createSpaceDiv: Division | null;
  setCreateSpaceDiv: Dispatch<SetStateAction<Division | null>>;
  peoplePicker: ReturnType<typeof usePeoplePicker>;
  roomGroups: (DivisionGroup | { group_id: string; display_name: string })[];
  firmStrict: boolean;
  roomStrictOnly: boolean;
  divChanged: boolean;
  divForm: DivisionForm;
  setDivForm: Dispatch<SetStateAction<DivisionForm>>;
  divisionActions: {
    savingDiv: boolean;
    saveDiv: (e: React.FormEvent) => Promise<undefined>;
    spaceForm: { name: string; admission: string[][]; barriers: string[]; label_mode: Mode };
    setSpaceForm: Dispatch<
      SetStateAction<{ name: string; admission: string[][]; barriers: string[]; label_mode: Mode }>
    >;
    creatingSpace: boolean;
    submitCreateSpace: (e: React.FormEvent) => Promise<undefined>;
  };
  adm: { rule: string[][]; mode: Mode };
  setAdm: Dispatch<SetStateAction<{ rule: string[][]; mode: Mode }>>;
  admissionPreview: {
    admBusy: boolean;
    admPreview: AdmissionPreview | null;
    setAdmPreview: Dispatch<SetStateAction<AdmissionPreview | null>>;
    runAdmission: (apply: boolean) => Promise<undefined>;
  };
};

function DivisionDialogs({
  props,
  noCatalog,
  servers,
  admSpace,
  setAdmSpace,
  editDiv,
  setEditDiv,
  createSpaceDiv,
  setCreateSpaceDiv,
  peoplePicker,
  roomGroups,
  firmStrict,
  roomStrictOnly,
  divChanged,
  divForm,
  setDivForm,
  divisionActions,
  adm,
  setAdm,
  admissionPreview,
}: DivisionDialogsProps) {
  const { pick } = peoplePicker;
  return (
    <>
      <EditDivisionSection
        props={props}
        noCatalog={noCatalog}
        servers={servers}
        editDiv={editDiv}
        setEditDiv={setEditDiv}
        peoplePicker={peoplePicker}
        firmStrict={firmStrict}
        divChanged={divChanged}
        divForm={divForm}
        setDivForm={setDivForm}
        divisionActions={divisionActions}
      />

      <NewSpaceModal
        createSpaceDiv={createSpaceDiv}
        setCreateSpaceDiv={setCreateSpaceDiv}
        pick={pick}
        roomGroups={roomGroups}
        roomStrictOnly={roomStrictOnly}
        divisionActions={divisionActions}
      />

      <DivisionJoinersModal
        admSpace={admSpace}
        setAdmSpace={setAdmSpace}
        roomGroups={roomGroups}
        roomStrictOnly={roomStrictOnly}
        adm={adm}
        setAdm={setAdm}
        admissionPreview={admissionPreview}
      />
    </>
  );
}

export function AdminDivisionsTab(props: AdminDivisionsTabProps) {
  const { divisions, divisionSpaces, platform, onChanged } = props;
  const { servers: catalog, failed: noCatalog } = useToolCatalog(divisions);
  const servers = useMemo(() => catalog && catalog.filter((s) => !s.firm_only), [catalog]);
  const [admSpace, setAdmSpace] = useState<Space | null>(null);
  const [editDiv, setEditDiv] = useState<Division | null>(null);
  const [createSpaceDiv, setCreateSpaceDiv] = useState<Division | null>(null);
  const openId = editDiv?.division_id ?? createSpaceDiv?.division_id ?? admSpace?.division_id ?? null;
  const peoplePicker = usePeoplePicker(openId);
  const { pick } = peoplePicker;
  const owner = divisions.find((d) => d.division_id === (createSpaceDiv ?? admSpace)?.division_id);
  const roomGroups = (owner?.group_ids ?? []).map(
    (id) => pick?.groups.find((g) => g.group_id === id) ?? { group_id: id, display_name: id },
  );
  const firmStrict = platform?.default_label_mode === "strict";
  const roomStrictOnly = firmStrict || owner?.label_mode === "strict";
  const { modeFilter, setModeFilter, search, setSearch, filteredDivisions } = useDivisionFilter(
    divisions,
    divisionSpaces,
  );

  const [divChanged, setDivChanged] = useState(false);
  const [divForm, setDivForm] = useState<DivisionForm>(() => divisionForm({}));
  const divisionActions = useDivisionActions({
    onChanged,
    editDiv,
    setEditDiv,
    createSpaceDiv,
    setCreateSpaceDiv,
    divForm,
    setDivForm,
    setDivChanged,
  });
  const { setSpaceForm } = divisionActions;
  const [adm, setAdm] = useState({ rule: [] as string[][], mode: "per_person" as Mode });
  const admissionPreview = useAdmissionPreview(onChanged, admSpace, setAdmSpace, adm);
  const { setAdmPreview } = admissionPreview;
  return (
    <div data-testid="conclave-admin-divisions-tab" className="flex flex-col gap-3">
      <DivisionFilterBar
        modeFilter={modeFilter}
        setModeFilter={setModeFilter}
        search={search}
        setSearch={setSearch}
      />

      {filteredDivisions.length === 0 ? (
        <AdminEmptyState icon={<Building2 size={22} />} title="No matching divisions" />
      ) : (
        <DivisionListSection
          props={props}
          servers={servers}
          setAdmSpace={setAdmSpace}
          setEditDiv={setEditDiv}
          setCreateSpaceDiv={setCreateSpaceDiv}
          firmStrict={firmStrict}
          filteredDivisions={filteredDivisions}
          setDivChanged={setDivChanged}
          setDivForm={setDivForm}
          setSpaceForm={setSpaceForm}
          setAdm={setAdm}
          setAdmPreview={setAdmPreview}
        />
      )}

      <DivisionDialogs
        props={props}
        noCatalog={noCatalog}
        servers={servers}
        admSpace={admSpace}
        setAdmSpace={setAdmSpace}
        editDiv={editDiv}
        setEditDiv={setEditDiv}
        createSpaceDiv={createSpaceDiv}
        setCreateSpaceDiv={setCreateSpaceDiv}
        peoplePicker={peoplePicker}
        roomGroups={roomGroups}
        firmStrict={firmStrict}
        roomStrictOnly={roomStrictOnly}
        divChanged={divChanged}
        divForm={divForm}
        setDivForm={setDivForm}
        divisionActions={divisionActions}
        adm={adm}
        setAdm={setAdm}
        admissionPreview={admissionPreview}
      />
    </div>
  );
}

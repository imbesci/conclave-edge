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

export function AdminDivisionsTab({
  divisions,
  divisionSpaces,
  settingsIn,
  spacesIn,
  manageIn,
  mayRelax,
  platform,
  onChanged,
}: AdminDivisionsTabProps) {
  const { servers: catalog, failed: noCatalog } = useToolCatalog(divisions);
  const servers = useMemo(() => catalog && catalog.filter((s) => !s.firm_only), [catalog]);
  const [admSpace, setAdmSpace] = useState<Space | null>(null);
  const [editDiv, setEditDiv] = useState<Division | null>(null);
  const [createSpaceDiv, setCreateSpaceDiv] = useState<Division | null>(null);
  const openId = editDiv?.division_id ?? createSpaceDiv?.division_id ?? admSpace?.division_id ?? null;
  const { pick, pickFailed } = usePeoplePicker(openId);
  const owner = divisions.find((d) => d.division_id === (createSpaceDiv ?? admSpace)?.division_id);
  const roomGroups = (owner?.group_ids ?? []).map(
    (id) => pick?.groups.find((g) => g.group_id === id) ?? { group_id: id, display_name: id },
  );
  const firmStrict = platform?.default_label_mode === "strict";
  const roomStrictOnly = firmStrict || owner?.label_mode === "strict";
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
  const { savingDiv, saveDiv, setSpaceForm } = divisionActions;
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
      )}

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
    </div>
  );
}

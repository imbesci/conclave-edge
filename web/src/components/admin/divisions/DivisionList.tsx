import type { AdmissionPreview } from "@/lib/api/types/people";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { Space, Division } from "@/lib/api";
import { type CatalogServer, choiceInWords, allowedList } from "@/lib/agents/tool-choice";
import { Hash, Pencil, Plus, Shield } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { admissionInWords } from "../pickers/AdmissionPicker";
import { AdminSubRow } from "../shared/AdminRows";
import { AdminMetaGrid, AdminMetaItem } from "../shared/AdminMeta";
import { AdminCardHeader } from "../shared/AdminCardHeader";
import { AdminCard } from "../shared/AdminCard";
import { divisionForm, tokensInWords, runsInWords } from "./divisions-helpers";
import type { DivisionForm, Mode } from "./divisions-types";

type DivisionListProps = {
  divisionSpaces: Space[];
  settingsIn: string[];
  spacesIn: string[];
  servers: CatalogServer[] | null;
  setEditDiv: Dispatch<SetStateAction<Division | null>>;
  setCreateSpaceDiv: Dispatch<SetStateAction<Division | null>>;
  setAdmSpace: Dispatch<SetStateAction<Space | null>>;
  firmStrict: boolean;
  filteredDivisions: Division[];
  setDivForm: Dispatch<SetStateAction<DivisionForm>>;
  setDivChanged: Dispatch<SetStateAction<boolean>>;
  setSpaceForm: Dispatch<
    SetStateAction<{ name: string; admission: string[][]; barriers: string[]; label_mode: Mode }>
  >;
  setAdm: Dispatch<SetStateAction<{ rule: string[][]; mode: Mode }>>;
  setAdmPreview: Dispatch<SetStateAction<AdmissionPreview | null>>;
};
type DivisionCardHeaderProps = {
  setEditDiv: Dispatch<SetStateAction<Division | null>>;
  setCreateSpaceDiv: Dispatch<SetStateAction<Division | null>>;
  firmStrict: boolean;
  setDivForm: Dispatch<SetStateAction<DivisionForm>>;
  setDivChanged: Dispatch<SetStateAction<boolean>>;
  setSpaceForm: Dispatch<
    SetStateAction<{ name: string; admission: string[][]; barriers: string[]; label_mode: Mode }>
  >;
  d: Division;
  maySet: boolean;
  mayMakeSpaces: boolean;
};

function DivisionCardHeader({
  setEditDiv,
  setCreateSpaceDiv,
  firmStrict,
  setDivForm,
  setDivChanged,
  setSpaceForm,
  d,
  maySet,
  mayMakeSpaces,
}: DivisionCardHeaderProps) {
  return (
    <AdminCardHeader
      title={d.display_name}
      badges={
        <>
          {d.label_mode === "strict" && <Badge variant="warning">Strict reading</Badge>}
          {!d.allow_cross_division_rooms && <Badge variant="secondary">No rooms with other divisions</Badge>}
        </>
      }
      actions={
        (maySet || mayMakeSpaces) && (
          <>
            {mayMakeSpaces && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setCreateSpaceDiv(d);
                  setSpaceForm({
                    name: "",
                    admission: d.group_ids[0] ? [[d.group_ids[0]]] : [],
                    barriers: [],
                    label_mode: firmStrict ? "strict" : d.label_mode,
                  });
                }}
              >
                <Plus size={12} /> New room
              </Button>
            )}
            {maySet && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditDiv(d);
                  setDivForm(divisionForm(d));
                  setDivChanged(false);
                }}
              >
                <Pencil size={12} /> Edit division
              </Button>
            )}
          </>
        )
      }
    />
  );
}

type DivisionMetaGridProps = { servers: CatalogServer[] | null; d: Division };

function DivisionMetaGrid({ servers, d }: DivisionMetaGridProps) {
  return (
    <AdminMetaGrid>
      <AdminMetaItem label="Groups">
        {d.group_ids.length ? (
          d.group_ids.map((g) => (
            <Badge key={g} variant="outline">
              {g}
            </Badge>
          ))
        ) : (
          <span className="lbl">none</span>
        )}
      </AdminMetaItem>
      <AdminMetaItem label="Tools">
        <span>
          {d.enabled_tools.length
            ? servers
              ? choiceInWords(
                  servers,
                  allowedList(servers, d.enabled_tools, () => {}),
                  "on",
                )
              : "Only some"
            : "All"}
        </span>
      </AdminMetaItem>
      <AdminMetaItem label="Limits">
        <span>
          {tokensInWords(d.token_budget_per_task)} a run · {runsInWords(d.max_concurrent_tasks_per_room)} at
          once in a room
        </span>
      </AdminMetaItem>
    </AdminMetaGrid>
  );
}

export function DivisionList({
  divisionSpaces,
  settingsIn,
  spacesIn,
  servers,
  setEditDiv,
  setCreateSpaceDiv,
  setAdmSpace,
  firmStrict,
  filteredDivisions,
  setDivForm,
  setDivChanged,
  setSpaceForm,
  setAdm,
  setAdmPreview,
}: DivisionListProps) {
  return (
    <div className="flex flex-col gap-3">
      {filteredDivisions.map((d) => {
        const spaces = divisionSpaces.filter((s) => s.division_id === d.division_id);
        const maySet = settingsIn.includes(d.division_id);
        const mayMakeSpaces = spacesIn.includes(d.division_id);
        return (
          <AdminCard key={d.division_id}>
            <DivisionCardHeader
              setEditDiv={setEditDiv}
              setCreateSpaceDiv={setCreateSpaceDiv}
              firmStrict={firmStrict}
              setDivForm={setDivForm}
              setDivChanged={setDivChanged}
              setSpaceForm={setSpaceForm}
              d={d}
              maySet={maySet}
              mayMakeSpaces={mayMakeSpaces}
            />
            <DivisionMetaGrid servers={servers} d={d} />
            <div className="flex flex-col gap-[7px] border-t border-[var(--line)] pt-2.5">
              <div className="lbl font-semibold">Rooms ({spaces.length})</div>
              {spaces.length === 0 ? (
                <div className="lbl">No rooms yet.</div>
              ) : (
                spaces.map((sp) => (
                  <AdminSubRow key={sp.space_id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Hash size={13} className="text-muted-foreground" />
                      <strong className="text-[13px]">{sp.name}</strong>
                      {sp.label_mode === "strict" && <Badge variant="warning">Strict reading</Badge>}
                      {sp.admission?.length ? (
                        <span className="lbl">For {admissionInWords(sp.admission, [])}</span>
                      ) : null}
                      {sp.barriers?.length ? (
                        <span className="lbl">Barriers: {sp.barriers.join(", ")}</span>
                      ) : null}
                    </div>
                    {mayMakeSpaces && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAdmSpace(sp);
                          setAdm({ rule: sp.admission ?? [], mode: sp.label_mode ?? "per_person" });
                          setAdmPreview(null);
                        }}
                      >
                        <Shield size={12} /> Who can join
                      </Button>
                    )}
                  </AdminSubRow>
                ))
              )}
            </div>
          </AdminCard>
        );
      })}
    </div>
  );
}

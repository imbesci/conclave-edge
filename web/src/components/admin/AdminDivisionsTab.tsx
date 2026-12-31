import { Building2, Hash, Pencil, Plus, Shield } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type Division, type DivisionChoices, type PlatformConfig, type Space } from "@/lib/api";
import { changedFields, rebaseForm } from "@/lib/form-merge";
import { allowedList, allows, type CatalogServer, choiceInWords } from "@/lib/tool-choice";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import {
  AdmissionPicker,
  admissionInWords,
  NumberSelect,
  PickField,
  PickList,
  ToolPicker,
  useToolCatalog,
} from "./AdminPickers";
import {
  AdminAlertBanner,
  AdminCard,
  AdminCardHeader,
  AdminEmptyState,
  AdminField,
  AdminFilterBar,
  AdminMetaGrid,
  AdminMetaItem,
  AdminSubRow,
  AdminToggle,
} from "./AdminPrimitives";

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

type DivisionForm = {
  display_name: string;
  group_ids: string[];
  limit_tools: boolean;
  enabled_tools: string[];
  label_mode: string;
  token_budget_per_task: string;
  max_concurrent_tasks_per_room: string;
  allow_cross_division_rooms: boolean;
};

const divisionForm = (d: Partial<Division>): DivisionForm => ({
  display_name: d.display_name ?? "",
  group_ids: d.group_ids ?? [],
  limit_tools: Boolean(d.enabled_tools?.length),
  enabled_tools: d.enabled_tools ?? [],
  label_mode: d.label_mode ?? "per_person",
  token_budget_per_task: String(d.token_budget_per_task ?? 1000000),
  max_concurrent_tasks_per_room: String(d.max_concurrent_tasks_per_room ?? 3),
  allow_cross_division_rooms: d.allow_cross_division_rooms ?? true,
});

const BUDGETS = [100_000, 250_000, 500_000, 1_000_000, 2_000_000, 3_000_000, 5_000_000];
const AT_ONCE = [1, 2, 3, 5, 10, 20, 50];
export const tokensInWords = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString()} million tokens` : `${n.toLocaleString()} tokens`;
export const runsInWords = (n: number) => (n === 1 ? "1 run" : `${n} runs`);

export const READING_RULES = {
  per_person: "What every member may read",
  strict: "Only what the members’ shared groups may read",
} as const;
type Mode = keyof typeof READING_RULES;

function ReadingRule({
  value,
  onChange,
  strictOnly,
}: {
  value: string;
  onChange: (mode: Mode) => void;
  strictOnly: boolean;
}) {
  return (
    <AdminField
      label="What agents may read in a room"
      hint={strictOnly ? "The looser rule isn’t open to you here." : undefined}
    >
      <select value={value} onChange={(e) => onChange(e.target.value as Mode)}>
        {Object.entries(READING_RULES).map(([id, words]) => (
          <option key={id} value={id} disabled={strictOnly && id === "per_person" && value !== id}>
            {words}
          </option>
        ))}
      </select>
    </AdminField>
  );
}

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

type UseDivisionActionsOptions = {
  onChanged: () => void;
  editDiv: Division | null;
  setEditDiv: Dispatch<SetStateAction<Division | null>>;
  createSpaceDiv: Division | null;
  setCreateSpaceDiv: Dispatch<SetStateAction<Division | null>>;
  divForm: DivisionForm;
  setDivForm: Dispatch<SetStateAction<DivisionForm>>;
  setDivChanged: Dispatch<SetStateAction<boolean>>;
};

function useDivisionActions({
  onChanged,
  editDiv,
  setEditDiv,
  createSpaceDiv,
  setCreateSpaceDiv,
  divForm,
  setDivForm,
  setDivChanged,
}: UseDivisionActionsOptions) {
  const [savingDiv, setSavingDiv] = useState(false);
  const saveDiv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDiv || savingDiv) return;
    const base = divisionForm(editDiv);
    const changed = changedFields(base, divForm);
    if (changed.length === 0) return void toast.info("Nothing has changed.");
    if (divForm.limit_tools && divForm.enabled_tools.length === 0)
      return void toast.error("Tick at least one tool, or allow all of them.");

    const body: Record<string, unknown> = {};
    for (const field of changed) {
      const value = divForm[field];
      if (field === "limit_tools" || field === "enabled_tools") {
        const tools = divForm.limit_tools ? divForm.enabled_tools : [];
        if (tools.length || base.enabled_tools.length) body.enabled_tools = tools;
      } else if (field === "token_budget_per_task" || field === "max_concurrent_tasks_per_room")
        body[field] = Number(value);
      else body[field] = typeof value === "string" ? value.trim() : value;
    }
    if (Object.keys(body).length === 0) return void toast.info("Nothing has changed.");
    setSavingDiv(true);
    try {
      const latest = (await api.divisions()).find((d) => d.division_id === editDiv.division_id);
      if (latest && changedFields(base, divisionForm(latest)).length > 0) {
        setDivForm(rebaseForm(base, divForm, divisionForm(latest)));
        setEditDiv(latest);
        setDivChanged(true);
        toast.error("Someone else changed this division. Check it, then save again.");
        return;
      }
      await api.patchDivision(editDiv.division_id, body);
      toast.success(`Updated ${divForm.display_name.trim()}`);
      setEditDiv(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not update division");
    } finally {
      setSavingDiv(false);
    }
  };
  const [spaceForm, setSpaceForm] = useState({
    name: "",
    admission: [] as string[][],
    barriers: [] as string[],
    label_mode: "per_person" as Mode,
  });
  const [creatingSpace, setCreatingSpace] = useState(false);
  const submitCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createSpaceDiv || !spaceForm.name.trim() || creatingSpace) return;
    const admission = spaceForm.admission.filter((line) => line.length > 0);
    if (admission.length === 0) return void toast.error("Choose who can join.");
    setCreatingSpace(true);
    try {
      await api.createDivisionSpace(createSpaceDiv.division_id, {
        name: spaceForm.name.trim(),
        admission,
        label_mode: spaceForm.label_mode,
        ...(spaceForm.barriers.length ? { barriers: spaceForm.barriers } : {}),
      });
      toast.success(`Created ${spaceForm.name.trim()}`);
      setCreateSpaceDiv(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not create the room");
    } finally {
      setCreatingSpace(false);
    }
  };
  return { savingDiv, saveDiv, spaceForm, setSpaceForm, creatingSpace, submitCreateSpace };
}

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
  setAdmPreview: Dispatch<
    SetStateAction<{
      current_members: number;
      would_remove_count: number;
      running_tasks_to_cancel: number;
      permitted_labels_before: number;
      permitted_labels_after: number;
    } | null>
  >;
};

function DivisionList({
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
            <AdminCardHeader
              title={d.display_name}
              badges={
                <>
                  {d.label_mode === "strict" && <Badge variant="warning">Strict reading</Badge>}
                  {!d.allow_cross_division_rooms && (
                    <Badge variant="secondary">No rooms with other divisions</Badge>
                  )}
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
                  {tokensInWords(d.token_budget_per_task)} a run ·{" "}
                  {runsInWords(d.max_concurrent_tasks_per_room)} at once in a room
                </span>
              </AdminMetaItem>
            </AdminMetaGrid>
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

type EditDivisionModalProps = {
  manageIn: string[];
  mayRelax: boolean;
  platform: PlatformConfig | undefined;
  noCatalog: boolean;
  servers: CatalogServer[] | null;
  editDiv: Division | null;
  setEditDiv: Dispatch<SetStateAction<Division | null>>;
  pick: DivisionChoices | null;
  pickFailed: boolean;
  firmStrict: boolean;
  divForm: DivisionForm;
  setDivForm: Dispatch<SetStateAction<DivisionForm>>;
  divChanged: boolean;
  savingDiv: boolean;
  saveDiv: (e: React.FormEvent) => Promise<undefined>;
};

type DivisionSettingsFieldsProps = {
  mayRelax: boolean;
  platform: PlatformConfig | undefined;
  noCatalog: boolean;
  servers: CatalogServer[] | null;
  editDiv: Division;
  pick: DivisionChoices | null;
  pickFailed: boolean;
  firmStrict: boolean;
  divForm: DivisionForm;
  full: boolean;
  set: (patch: Partial<DivisionForm>) => void;
  ceiling: string[];
  mustLimit: boolean;
};

function DivisionSettingsFields({
  mayRelax,
  platform,
  noCatalog,
  servers,
  editDiv,
  pick,
  pickFailed,
  firmStrict,
  divForm,
  full,
  set,
  ceiling,
  mustLimit,
}: DivisionSettingsFieldsProps) {
  return (
    <>
      <AdminField label="Name">
        <input
          required
          value={divForm.display_name}
          onChange={(e) => set({ display_name: e.target.value })}
        />
      </AdminField>

      <PickField
        label="Groups that belong to it"
        hint={
          full
            ? "From your firm’s directory. Only these groups can be let into the division’s rooms."
            : "Only a platform admin can change these."
        }
      >
        {pick ? (
          <PickList
            label="Groups"
            value={divForm.group_ids}
            onChange={(group_ids) => set({ group_ids })}
            disabled={!full}
            empty="The directory has no groups yet."
            options={pick.groups.map((g) => ({
              id: g.group_id,
              label: g.display_name,
              about: g.known
                ? [people(g.people), g.also_in.length && `also in ${g.also_in.join(", ")}`]
                    .filter(Boolean)
                    .join(" · ")
                : "Not in the directory",
              locked:
                g.rooms.length && editDiv.group_ids.includes(g.group_id)
                  ? `${people(g.people)} · lets people into ${g.rooms.join(", ")}`
                  : undefined,
            }))}
          />
        ) : (
          <span className="lbl">
            {pickFailed ? "The groups didn’t load. Close this and try again." : "Loading…"}
          </span>
        )}
      </PickField>

      <ReadingRule
        value={divForm.label_mode}
        onChange={(label_mode) => set({ label_mode })}
        strictOnly={firmStrict || (!mayRelax && editDiv.label_mode === "strict")}
      />
      <div className="form-row-2">
        <AdminField label="Most one run may use">
          <NumberSelect
            presets={BUDGETS}
            words={tokensInWords}
            max={full ? undefined : editDiv.token_budget_per_task}
            value={divForm.token_budget_per_task}
            onChange={(v) => set({ token_budget_per_task: v })}
          />
        </AdminField>
        <AdminField label="At once in a room">
          <NumberSelect
            presets={AT_ONCE}
            words={runsInWords}
            max={platform?.max_concurrent_tasks_per_room}
            value={divForm.max_concurrent_tasks_per_room}
            onChange={(v) => set({ max_concurrent_tasks_per_room: v })}
          />
        </AdminField>
      </div>
      <AdminToggle
        checked={divForm.allow_cross_division_rooms}
        onChange={(allow_cross_division_rooms) => set({ allow_cross_division_rooms })}
        disabled={!full && !editDiv.allow_cross_division_rooms}
        label="People can share private rooms with other divisions"
      />

      <PickField label="Tools agents can use here">
        <div className="flex flex-wrap gap-x-5 gap-y-1.5" role="radiogroup" aria-label="Which tools">
          <label className="pick-radio">
            <input
              type="radio"
              name="div-tools"
              checked={!divForm.limit_tools}
              disabled={mustLimit}
              onChange={() => set({ limit_tools: false })}
            />{" "}
            All tools, and any added later
          </label>
          <label className="pick-radio">
            <input
              type="radio"
              name="div-tools"
              checked={divForm.limit_tools}
              onChange={() =>
                set({
                  limit_tools: true,
                  ...(divForm.enabled_tools.length
                    ? {}
                    : { enabled_tools: (servers ?? []).map((s) => `${s.server_id}.*`) }),
                })
              }
            />{" "}
            Only the ones I tick
          </label>
        </div>
        {divForm.limit_tools &&
          (servers ? (
            <ToolPicker
              servers={servers}
              choices={allowedList(servers, divForm.enabled_tools, (enabled_tools) => set({ enabled_tools }))}
              may={
                mustLimit
                  ? (tool) => ceiling.includes(tool) || (!tool.endsWith(".*") && allows(ceiling, tool))
                  : undefined
              }
            />
          ) : (
            <span className="lbl">
              {noCatalog ? "The list of tools didn’t load. Refresh the page and try again." : "Loading…"}
            </span>
          ))}
        {mustLimit && (
          <span className="lbl">You can take tools away here. A platform admin can add them.</span>
        )}
      </PickField>
    </>
  );
}

function EditDivisionModal({
  manageIn,
  mayRelax,
  platform,
  noCatalog,
  servers,
  editDiv,
  setEditDiv,
  pick,
  pickFailed,
  firmStrict,
  divForm,
  setDivForm,
  divChanged,
  savingDiv,
  saveDiv,
}: EditDivisionModalProps) {
  return (
    <Modal
      open={Boolean(editDiv)}
      onOpenChange={(v) => !v && setEditDiv(null)}
      title={`Edit ${editDiv?.display_name ?? ""}`}
      ariaLabel="Edit division"
      formId="div-edit-form"
      onSubmit={(e) => void saveDiv(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setEditDiv(null)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={savingDiv}>
            {savingDiv ? "Saving…" : "Save division"}
          </Button>
        </>
      }
    >
      {divChanged && (
        <div className="safe-note !mt-0" role="status">
          Someone else changed this division while you were editing. The form shows the new settings with your
          edits kept. Check them before you save.
        </div>
      )}
      {editDiv &&
        (() => {
          const full = manageIn.includes(editDiv.division_id);
          const set = (patch: Partial<DivisionForm>) => setDivForm((f) => ({ ...f, ...patch }));
          const ceiling = editDiv.enabled_tools;
          const mustLimit = !full && ceiling.length > 0;
          return (
            <DivisionSettingsFields
              mayRelax={mayRelax}
              platform={platform}
              noCatalog={noCatalog}
              servers={servers}
              editDiv={editDiv}
              pick={pick}
              pickFailed={pickFailed}
              firmStrict={firmStrict}
              divForm={divForm}
              full={full}
              set={set}
              ceiling={ceiling}
              mustLimit={mustLimit}
            />
          );
        })()}
    </Modal>
  );
}

type NewSpaceModalProps = {
  createSpaceDiv: Division | null;
  setCreateSpaceDiv: Dispatch<SetStateAction<Division | null>>;
  pick: DivisionChoices | null;
  roomGroups: (
    | {
        group_id: string;
        display_name: string;
        people: number;
        also_in: string[];
        known: boolean;
        rooms: string[];
      }
    | { group_id: string; display_name: string }
  )[];
  roomStrictOnly: boolean;
  spaceForm: { name: string; admission: string[][]; barriers: string[]; label_mode: Mode };
  setSpaceForm: Dispatch<
    SetStateAction<{ name: string; admission: string[][]; barriers: string[]; label_mode: Mode }>
  >;
  creatingSpace: boolean;
  submitCreateSpace: (e: React.FormEvent) => Promise<undefined>;
};

function NewSpaceModal({
  createSpaceDiv,
  setCreateSpaceDiv,
  pick,
  roomGroups,
  roomStrictOnly,
  spaceForm,
  setSpaceForm,
  creatingSpace,
  submitCreateSpace,
}: NewSpaceModalProps) {
  return (
    <Modal
      open={Boolean(createSpaceDiv)}
      onOpenChange={(v) => !v && setCreateSpaceDiv(null)}
      title={`New room in ${createSpaceDiv?.display_name ?? ""}`}
      ariaLabel="Create division space"
      formId="create-div-space-form"
      onSubmit={(e) => void submitCreateSpace(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setCreateSpaceDiv(null)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={creatingSpace}>
            {creatingSpace ? "Creating…" : "Create room"}
          </Button>
        </>
      }
    >
      <AdminField label="Name">
        <input
          required
          value={spaceForm.name}
          onChange={(e) => setSpaceForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="Credit special situations"
        />
      </AdminField>
      <AdmissionPicker
        rule={spaceForm.admission}
        groups={roomGroups}
        onChange={(admission) => setSpaceForm((f) => ({ ...f, admission }))}
      />
      <ReadingRule
        value={spaceForm.label_mode}
        onChange={(label_mode) => setSpaceForm((f) => ({ ...f, label_mode }))}
        strictOnly={roomStrictOnly}
      />
      {Boolean(pick?.barriers.length) && (
        <PickField label="Information barriers" hint="Leave all of them unticked to use your own.">
          <PickList
            label="Information barriers"
            options={pick!.barriers.map((b) => ({ id: b, label: b }))}
            value={spaceForm.barriers}
            onChange={(barriers) => setSpaceForm((f) => ({ ...f, barriers }))}
          />
        </PickField>
      )}
    </Modal>
  );
}

type DivisionJoinersModalProps = {
  admSpace: Space | null;
  setAdmSpace: Dispatch<SetStateAction<Space | null>>;
  roomGroups: (
    | {
        group_id: string;
        display_name: string;
        people: number;
        also_in: string[];
        known: boolean;
        rooms: string[];
      }
    | { group_id: string; display_name: string }
  )[];
  roomStrictOnly: boolean;
  adm: { rule: string[][]; mode: Mode };
  setAdm: Dispatch<SetStateAction<{ rule: string[][]; mode: Mode }>>;
  admPreview: {
    current_members: number;
    would_remove_count: number;
    running_tasks_to_cancel: number;
    permitted_labels_before: number;
    permitted_labels_after: number;
  } | null;
  setAdmPreview: Dispatch<
    SetStateAction<{
      current_members: number;
      would_remove_count: number;
      running_tasks_to_cancel: number;
      permitted_labels_before: number;
      permitted_labels_after: number;
    } | null>
  >;
  admBusy: boolean;
  runAdmission: (apply: boolean) => Promise<undefined>;
};

function DivisionJoinersModal({
  admSpace,
  setAdmSpace,
  roomGroups,
  roomStrictOnly,
  adm,
  setAdm,
  admPreview,
  setAdmPreview,
  admBusy,
  runAdmission,
}: DivisionJoinersModalProps) {
  return (
    <Modal
      open={Boolean(admSpace)}
      onOpenChange={(v) => !v && setAdmSpace(null)}
      title={`Who can join ${admSpace?.name ?? ""}`}
      ariaLabel="Edit space admission"
      formId="adm-edit-form"
      onSubmit={(e) => {
        e.preventDefault();
        void runAdmission(true);
      }}
      footer={
        <>
          <Button variant="outline" onClick={() => setAdmSpace(null)}>
            Cancel
          </Button>
          <Button variant="outline" disabled={admBusy} onClick={() => void runAdmission(false)}>
            Check the effect
          </Button>
          <Button type="submit" variant="accent" disabled={admBusy}>
            Save
          </Button>
        </>
      }
    >
      <AdmissionPicker
        rule={adm.rule}
        groups={roomGroups}
        onChange={(rule) => {
          setAdm((a) => ({ ...a, rule }));
          setAdmPreview(null);
        }}
      />
      <ReadingRule
        value={adm.mode}
        onChange={(mode) => {
          setAdm((a) => ({ ...a, mode }));
          setAdmPreview(null);
        }}
        strictOnly={roomStrictOnly}
      />
      {Boolean(admSpace?.barriers?.length) && (
        <span className="lbl">
          Information barriers: {admSpace!.barriers!.join(", ")}. They are set when a room is made and can’t
          be changed after.
        </span>
      )}
      <span className="lbl">
        Saving restarts the agents at work in this room, and removes members who no longer match.
      </span>
      {admPreview && (
        <AdminAlertBanner tone="info" className="text-[12.5px] leading-relaxed">
          Of {people(admPreview.current_members)} in the room, <b>{admPreview.would_remove_count}</b> would be
          removed. <b>{admPreview.running_tasks_to_cancel}</b> running{" "}
          {admPreview.running_tasks_to_cancel === 1 ? "task" : "tasks"} would be cancelled. Agents could read{" "}
          {admPreview.permitted_labels_after} kinds of content (now {admPreview.permitted_labels_before}).
        </AdminAlertBanner>
      )}
    </Modal>
  );
}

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

function useAdmissionPreview(
  onChanged: () => void,
  admSpace: Space | null,
  setAdmSpace: Dispatch<SetStateAction<Space | null>>,
  adm: { rule: string[][]; mode: Mode },
) {
  const admissionPayload = () => ({
    admission: adm.rule.filter((line) => line.length > 0),
    label_mode: adm.mode,
  });
  const [admBusy, setAdmBusy] = useState(false);
  const [admPreview, setAdmPreview] = useState<{
    current_members: number;
    would_remove_count: number;
    running_tasks_to_cancel: number;
    permitted_labels_before: number;
    permitted_labels_after: number;
  } | null>(null);
  const runAdmission = async (apply: boolean) => {
    if (!admSpace || admBusy) return;
    if (admissionPayload().admission.length === 0) return void toast.error("Choose who can join.");
    setAdmBusy(true);
    try {
      if (apply) {
        const res = await api.updateAdmission(admSpace.space_id, admissionPayload());
        toast.success(
          res.removed_count ? `Saved. ${people(res.removed_count)} removed from the room.` : "Saved",
        );
        setAdmSpace(null);
        onChanged();
      } else {
        setAdmPreview(await api.previewAdmission(admSpace.space_id, admissionPayload()));
      }
    } catch (err) {
      toast.error(
        (err as Error).message || (apply ? "Could not change who can join" : "Could not check the effect"),
      );
    } finally {
      setAdmBusy(false);
    }
  };
  return { admBusy, admPreview, setAdmPreview, runAdmission };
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
  const { savingDiv, saveDiv, spaceForm, setSpaceForm, creatingSpace, submitCreateSpace } =
    useDivisionActions({
      onChanged,
      editDiv,
      setEditDiv,
      createSpaceDiv,
      setCreateSpaceDiv,
      divForm,
      setDivForm,
      setDivChanged,
    });
  const [adm, setAdm] = useState({ rule: [] as string[][], mode: "per_person" as Mode });
  const { admBusy, admPreview, setAdmPreview, runAdmission } = useAdmissionPreview(
    onChanged,
    admSpace,
    setAdmSpace,
    adm,
  );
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
        spaceForm={spaceForm}
        setSpaceForm={setSpaceForm}
        creatingSpace={creatingSpace}
        submitCreateSpace={submitCreateSpace}
      />

      <DivisionJoinersModal
        admSpace={admSpace}
        setAdmSpace={setAdmSpace}
        roomGroups={roomGroups}
        roomStrictOnly={roomStrictOnly}
        adm={adm}
        setAdm={setAdm}
        admPreview={admPreview}
        setAdmPreview={setAdmPreview}
        admBusy={admBusy}
        runAdmission={runAdmission}
      />
    </div>
  );
}

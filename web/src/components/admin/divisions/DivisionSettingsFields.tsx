import type { PlatformConfig, Division, DivisionChoices } from "@/lib/api";
import { type CatalogServer, allowedList, allows } from "@/lib/agents/tool-choice";
import { ReadingRule } from "./ReadingRule";
import { NumberSelect } from "../pickers/NumberSelect";
import { ToolPicker } from "../pickers/ToolPicker";
import { PickList, PickField } from "../pickers/AdmissionPicker";
import { AdminToggle } from "../shared/AdminToggle";
import { AdminField } from "../shared/AdminFields";
import { people, tokensInWords, runsInWords } from "./divisions-helpers";
import type { DivisionForm } from "./divisions-types";

export const BUDGETS = [100000, 250000, 500000, 1000000, 2000000, 3000000, 5000000];
export const AT_ONCE = [1, 2, 3, 5, 10, 20, 50];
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
type DivisionGroupsFieldProps = {
  editDiv: Division;
  pick: DivisionChoices | null;
  pickFailed: boolean;
  divForm: DivisionForm;
  full: boolean;
  set: (patch: Partial<DivisionForm>) => void;
};

function DivisionGroupsField({ editDiv, pick, pickFailed, divForm, full, set }: DivisionGroupsFieldProps) {
  return (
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
  );
}

type DivisionToolsFieldProps = {
  noCatalog: boolean;
  servers: CatalogServer[] | null;
  divForm: DivisionForm;
  set: (patch: Partial<DivisionForm>) => void;
  ceiling: string[];
  mustLimit: boolean;
};

function DivisionToolsField({
  noCatalog,
  servers,
  divForm,
  set,
  ceiling,
  mustLimit,
}: DivisionToolsFieldProps) {
  return (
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
      {mustLimit && <span className="lbl">You can take tools away here. A platform admin can add them.</span>}
    </PickField>
  );
}

export function DivisionSettingsFields({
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

      <DivisionGroupsField
        editDiv={editDiv}
        pick={pick}
        pickFailed={pickFailed}
        divForm={divForm}
        full={full}
        set={set}
      />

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

      <DivisionToolsField
        noCatalog={noCatalog}
        servers={servers}
        divForm={divForm}
        set={set}
        ceiling={ceiling}
        mustLimit={mustLimit}
      />
    </>
  );
}

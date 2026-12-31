import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Sparkles } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { CheckItem } from "../shared/CheckItem";
import { FieldRow } from "../shared/SectionCard";
import type { Person, Space } from "@/lib/api";
import type { ConditionDraftRow, FormState } from "./monitor-form-types";
import { useMonitorDrafting } from "./hooks/useMonitorDrafting";
import { MonitorConditionsField } from "./MonitorConditionsField";
import { MonitorFiguresField } from "./MonitorFiguresField";
import { MonitorSubjectsField } from "./MonitorSubjectsField";
import { DraftResultNotice } from "./DraftResultNotice";
import { MonitorScheduleField } from "./MonitorScheduleField";

type MonitorSourceFieldProps = {
  userTouchedRef: RefObject<boolean>;
  spaceId: string;
  requestText: string;
  setRequestText: Dispatch<SetStateAction<string>>;
  draftBusy: boolean;
  runDraft: (sid: string, reqStr: string, msgId: string | null) => Promise<void>;
};
export function MonitorSourceField({
  userTouchedRef,
  spaceId,
  requestText,
  setRequestText,
  draftBusy,
  runDraft,
}: MonitorSourceFieldProps) {
  return (
    <FieldRow
      label="Describe what to watch (optional)"
      htmlFor="mon-request-input"
      hint="Or skip straight to the form below. Suggestions never start watching until you save."
    >
      <div className="flex items-center gap-2 flex-wrap">
        <Input
          id="mon-request-input"
          value={requestText}
          onChange={(e) => setRequestText(e.target.value)}
          placeholder="Tell me if Northwind's headroom drops below 10%"
          className="flex-[1_1_240px]"
        />
        <Button
          variant="secondary"
          disabled={draftBusy || !requestText.trim() || !spaceId}
          onClick={() => {
            userTouchedRef.current = false;
            void runDraft(spaceId, requestText, null);
          }}
        >
          {draftBusy ? <MatrixLoader size={13} active /> : <Sparkles size={13} />}
          Suggest setup
        </Button>
      </div>
    </FieldRow>
  );
}
export function DraftingNotice() {
  return (
    <ThinkingState
      status="thinking"
      title="Drafting monitor"
      showTimer={false}
      variant="panel"
      collapsible={false}
      steps={[
        {
          id: "suggest",
          kind: "search",
          label: "Looking up current figures and suggesting conditions — you can already edit the form below",
          status: "active",
        },
      ]}
    />
  );
}
type MonitorSpaceFieldProps = { memberSpaces: Space[]; spaceId: string; changeSpace: (sid: string) => void };
export function MonitorSpaceField({ memberSpaces, spaceId, changeSpace }: MonitorSpaceFieldProps) {
  return (
    <FieldRow label="Space" htmlFor="mon-space" hint="Checks only read sources this space is allowed to see.">
      <select
        id="mon-space"
        className="mon-select"
        value={spaceId}
        onChange={(e) => changeSpace(e.target.value)}
      >
        {memberSpaces.map((s) => (
          <option key={s.space_id} value={s.space_id}>
            {s.name} ({s.kind})
          </option>
        ))}
      </select>
    </FieldRow>
  );
}
type MonitorRecipientsFieldProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  spacePeople: Person[];
  toggleList: <T>(key: "onChanges" | "tellPeople", item: T) => void;
};
export function MonitorRecipientsField({
  form,
  touch,
  spacePeople,
  toggleList,
}: MonitorRecipientsFieldProps) {
  return (
    <FieldRow label="Who to tell">
      <div className="flex gap-3 flex-wrap">
        <CheckItem
          type="radio"
          name="mon-tell"
          checked={form.tell === "people"}
          onChange={() => touch({ tell: "people" })}
          label="Selected people"
        />
        <CheckItem
          type="radio"
          name="mon-tell"
          checked={form.tell === "everyone"}
          onChange={() => touch({ tell: "everyone" })}
          label="Everyone in this space"
        />
      </div>

      {form.tell === "people" && spacePeople.length > 0 && (
        <div className="mt-1 flex gap-3 flex-wrap">
          {spacePeople.map((p) => (
            <CheckItem
              key={p.principal_id}
              checked={form.tellPeople.includes(p.principal_id)}
              onChange={() => toggleList("tellPeople", p.principal_id)}
              label={p.display_name}
            />
          ))}
        </div>
      )}

      <CheckItem
        className="mt-1.5"
        checked={form.postInRoom}
        onChange={(v) => touch({ postInRoom: v })}
        label="Also post alerts in the conversation"
      />
    </FieldRow>
  );
}
type MonitorFormFieldsProps = {
  mode: "create" | "edit";
  fixedSpaceId: string | undefined;
  sourceMessageId: string | null;
  memberSpaces: Space[];
  form: FormState;
  setForm: Dispatch<SetStateAction<FormState>>;
  tzChoices: string[];
  userTouchedRef: RefObject<boolean>;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  error: string;
  spaceId: string;
  requestText: string;
  setRequestText: Dispatch<SetStateAction<string>>;
  monitorDrafting: ReturnType<typeof useMonitorDrafting>;
  cleanSubjects: string[];
  cleanFigures: { name: string; note: string }[];
  missingName: (c: ConditionDraftRow, field: "subject" | "figure") => string;
  docOnly: boolean;
  estimatedMonthly: number;
  toggleList: <T>(key: "onChanges" | "tellPeople", item: T) => void;
};
type SourceSectionProps = {
  userTouchedRef: RefObject<boolean>;
  spaceId: string;
  requestText: string;
  setRequestText: Dispatch<SetStateAction<string>>;
  draftBusy: boolean;
  runDraft: (sid: string, reqStr: string, msgId: string | null) => Promise<void>;
};

function SourceSection({
  userTouchedRef,
  spaceId,
  requestText,
  setRequestText,
  draftBusy,
  runDraft,
}: SourceSectionProps) {
  return (
    <MonitorSourceField
      userTouchedRef={userTouchedRef}
      spaceId={spaceId}
      requestText={requestText}
      setRequestText={setRequestText}
      draftBusy={draftBusy}
      runDraft={runDraft}
    />
  );
}

type MonitorNameFieldProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
};

function MonitorNameField({ form, touch }: MonitorNameFieldProps) {
  return (
    <FieldRow label="Monitor name" htmlFor="mon-name">
      <Input
        id="mon-name"
        value={form.name}
        maxLength={120}
        onChange={(e) => touch({ name: e.target.value })}
        placeholder="Northwind covenant headroom"
      />
    </FieldRow>
  );
}

type ScheduleSectionProps = {
  form: FormState;
  tzChoices: string[];
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  docOnly: boolean;
  estimatedMonthly: number;
  toggleList: <T>(key: "onChanges" | "tellPeople", item: T) => void;
};

function ScheduleSection({
  form,
  tzChoices,
  touch,
  docOnly,
  estimatedMonthly,
  toggleList,
}: ScheduleSectionProps) {
  return (
    <MonitorScheduleField
      form={form}
      tzChoices={tzChoices}
      touch={touch}
      docOnly={docOnly}
      estimatedMonthly={estimatedMonthly}
      toggleList={toggleList}
    />
  );
}

export function MonitorFormFields({
  mode,
  fixedSpaceId,
  sourceMessageId,
  memberSpaces,
  form,
  setForm,
  tzChoices,
  userTouchedRef,
  touch,
  error,
  spaceId,
  requestText,
  setRequestText,
  monitorDrafting,
  cleanSubjects,
  cleanFigures,
  missingName,
  docOnly,
  estimatedMonthly,
  toggleList,
}: MonitorFormFieldsProps) {
  const { draft, draftBusy, draftError, spacePeople, runDraft, changeSpace, renamingRef, followRename } =
    monitorDrafting;

  return (
    <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto px-[18px] py-4">
      {mode === "create" && !sourceMessageId && (
        <SourceSection
          userTouchedRef={userTouchedRef}
          spaceId={spaceId}
          requestText={requestText}
          setRequestText={setRequestText}
          draftBusy={draftBusy}
          runDraft={runDraft}
        />
      )}

      {draftBusy ? (
        <DraftingNotice />
      ) : (
        (draft || draftError) && (
          <DraftResultNotice
            userTouchedRef={userTouchedRef}
            spaceId={spaceId}
            monitorDrafting={monitorDrafting}
          />
        )
      )}

      {mode === "create" && !fixedSpaceId && (
        <MonitorSpaceField memberSpaces={memberSpaces} spaceId={spaceId} changeSpace={changeSpace} />
      )}

      <MonitorNameField form={form} touch={touch} />

      <MonitorSubjectsField form={form} touch={touch} renamingRef={renamingRef} followRename={followRename} />

      <MonitorFiguresField form={form} touch={touch} renamingRef={renamingRef} followRename={followRename} />

      <MonitorConditionsField
        form={form}
        touch={touch}
        cleanSubjects={cleanSubjects}
        cleanFigures={cleanFigures}
        missingName={missingName}
      />

      <ScheduleSection
        form={form}
        tzChoices={tzChoices}
        touch={touch}
        docOnly={docOnly}
        estimatedMonthly={estimatedMonthly}
        toggleList={toggleList}
      />

      <MonitorRecipientsField form={form} touch={touch} spacePeople={spacePeople} toggleList={toggleList} />

      {mode === "edit" && (
        <CheckItem
          checked={form.restartBaseline}
          onChange={(v) => setForm((p) => ({ ...p, restartBaseline: v }))}
          label='Reset starting baseline (compare "since start" rules from now on)'
        />
      )}

      {error && (
        <div className="alert-box" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

import { Loader2 } from "lucide-react";
import { type Dispatch, type SetStateAction, useMemo, useRef, useState } from "react";

import { type Space } from "@/lib/api";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/rooms/default-space";
import { CHECKS_PER_MONTH, formatChecksEstimate } from "@/lib/monitors/monitor-words";
import type { MonitorDraft, MonitorSummary } from "@/lib/monitors/monitor-types";
import { Button } from "@/components/ui/Button";
import { MonitorDialog } from "../shared/MonitorDialog";
import type { ConditionDraftRow, FormState } from "./monitor-form-types";
import { buildInitialForm } from "./logic/build-initial-form";
import { useMonitorSubmit } from "./hooks/useMonitorSubmit";
import { MonitorFormFields } from "./MonitorFormFields";
import { useMonitorDrafting } from "./hooks/useMonitorDrafting";

const TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Zurich",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "UTC",
];
export type MonitorFormModalProps = {
  open: boolean;
  mode: "create" | "edit";
  me: string;
  spaces?: Space[];
  fixedSpaceId?: string;
  initialSpaceId?: string;
  initialRequest?: string;
  sourceMessageId?: string | null;
  autoDraft?: boolean;
  existing?: MonitorSummary | null;
  onClose: () => void;
  onSaved: (monitor: MonitorSummary) => void;
};

type MonitorFormActionsProps = {
  mode: "create" | "edit";
  onClose: () => void;
  form: FormState;
  saving: boolean;
  estimatedMonthly: number;
};

function MonitorFormActions({ mode, onClose, form, saving, estimatedMonthly }: MonitorFormActionsProps) {
  return (
    <div className="flex items-center justify-between gap-2.5 flex-wrap px-[18px] py-3 border-t border-[var(--line)] bg-[var(--panel)] shrink-0">
      <span className="text-xs text-[var(--muted-text)]">
        {mode === "edit"
          ? "Existing history stays for unchanged names."
          : formatChecksEstimate(estimatedMonthly, form.onChanges)}
      </span>
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="ghost" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="accent" disabled={saving}>
          {saving && <Loader2 size={13} className="animate-spin" />}
          {mode === "edit" ? "Save changes" : "Start watching"}
        </Button>
      </div>
    </div>
  );
}

type UseMonitorSavingOptions = {
  props: MonitorFormModalProps;
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  setError: Dispatch<SetStateAction<string>>;
  spaceId: string;
  draft: MonitorDraft | null;
  setSaving: Dispatch<SetStateAction<boolean>>;
  cleanSubjects: string[];
};

function useMonitorSaving({
  props,
  form,
  touch,
  setError,
  spaceId,
  draft,
  setSaving,
  cleanSubjects,
}: UseMonitorSavingOptions) {
  const { mode, me, sourceMessageId = null, existing = null, onSaved } = props;
  const cleanFigures = form.figures
    .map((f) => ({ name: f.name.trim(), note: f.note.trim() }))
    .filter((f) => f.name);
  const missingName = (c: ConditionDraftRow, field: "subject" | "figure") => {
    if (field === "figure" && c.type === "new_document") return "";
    const names = field === "subject" ? cleanSubjects : cleanFigures.map((f) => f.name);
    return c[field] && !names.some((n) => n.toLowerCase() === c[field].toLowerCase()) ? c[field] : "";
  };
  const docOnly = cleanFigures.length === 0 && form.conditions.every((c) => c.type === "new_document");
  const estimatedMonthly = docOnly ? 0 : CHECKS_PER_MONTH[form.every];
  const toggleList = <T,>(key: "onChanges" | "tellPeople", item: T) =>
    touch((prev) => {
      const list = prev[key] as unknown as T[];
      return { ...prev, [key]: list.includes(item) ? list.filter((x) => x !== item) : [...list, item] };
    });
  const handleSubmit = useMonitorSubmit({
    mode,
    me,
    sourceMessageId,
    existing,
    onSaved,
    form,
    spaceId,
    draft,
    setError,
    setSaving,
    cleanSubjects,
    cleanFigures,
    missingName,
    docOnly,
  });
  return { cleanFigures, missingName, docOnly, estimatedMonthly, toggleList, handleSubmit };
}

export function MonitorFormModal(props: MonitorFormModalProps) {
  const {
    open,
    mode,
    me,
    spaces = [],
    fixedSpaceId,
    initialSpaceId,
    initialRequest = "",
    sourceMessageId = null,
    autoDraft = false,
    existing = null,
    onClose,
  } = props;
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const resolveSpaceId = () =>
    fixedSpaceId || existing?.space_id || initialSpaceId || pickDefaultSpace(memberSpaces);
  const [form, setForm] = useState<FormState>(() => buildInitialForm(mode, existing, me));
  const tzChoices = useMemo(
    () => (TIMEZONES.includes(form.timezone) ? TIMEZONES : [form.timezone, ...TIMEZONES]),
    [form.timezone],
  );
  const userTouchedRef = useRef(false);
  const touch = (updater: Partial<FormState> | ((prev: FormState) => FormState)) => {
    userTouchedRef.current = true;
    setForm((prev) => (typeof updater === "function" ? updater(prev) : { ...prev, ...updater }));
  };
  const [error, setError] = useState("");
  const [spaceId, setSpaceId] = useState(resolveSpaceId);
  const [requestText, setRequestText] = useState(initialRequest);
  const monitorDrafting = useMonitorDrafting({
    open,
    mode,
    me,
    fixedSpaceId,
    initialSpaceId,
    initialRequest,
    sourceMessageId,
    autoDraft,
    existing,
    memberSpaces,
    setForm,
    userTouchedRef,
    setError,
    spaceId,
    setSpaceId,
    setRequestText,
  });
  const { draft } = monitorDrafting;
  const [saving, setSaving] = useState(false);
  if (!open) return null;
  const cleanSubjects = form.subjects.map((s) => s.trim()).filter(Boolean);
  const { cleanFigures, missingName, docOnly, estimatedMonthly, toggleList, handleSubmit } = useMonitorSaving(
    { props, form, touch, setError, spaceId, draft, setSaving, cleanSubjects },
  );

  return (
    <MonitorDialog
      open={open}
      onClose={onClose}
      title={mode === "edit" ? "Edit monitor" : "Set up a monitor"}
    >
      <form className="flex min-h-0 flex-1 flex-col overflow-hidden" onSubmit={(e) => void handleSubmit(e)}>
        <MonitorFormFields
          mode={mode}
          fixedSpaceId={fixedSpaceId}
          sourceMessageId={sourceMessageId}
          memberSpaces={memberSpaces}
          form={form}
          setForm={setForm}
          tzChoices={tzChoices}
          userTouchedRef={userTouchedRef}
          touch={touch}
          error={error}
          spaceId={spaceId}
          requestText={requestText}
          setRequestText={setRequestText}
          monitorDrafting={monitorDrafting}
          cleanSubjects={cleanSubjects}
          cleanFigures={cleanFigures}
          missingName={missingName}
          docOnly={docOnly}
          estimatedMonthly={estimatedMonthly}
          toggleList={toggleList}
        />

        <MonitorFormActions
          mode={mode}
          onClose={onClose}
          form={form}
          saving={saving}
          estimatedMonthly={estimatedMonthly}
        />
      </form>
    </MonitorDialog>
  );
}

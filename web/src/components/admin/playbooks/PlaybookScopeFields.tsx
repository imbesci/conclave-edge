import type { Division, Space } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { AdminField } from "../shared/AdminFields";
import { EMPTY_PLAYBOOK } from "./playbooks-constants";

type PlaybookScopeFieldsProps = {
  divisions: Division[];
  isPlatform: boolean;
  adminDivisions: string[];
  matchingDivSpaces: (divId: string) => Space[];
  form: typeof EMPTY_PLAYBOOK;
  setForm: Dispatch<SetStateAction<typeof EMPTY_PLAYBOOK>>;
};

export function PlaybookScopeFields({
  divisions,
  isPlatform,
  adminDivisions,
  matchingDivSpaces,
  form,
  setForm,
}: PlaybookScopeFieldsProps) {
  return (
    <div className="form-row-3">
      <AdminField label="Division">
        <select
          value={form.division_id}
          onChange={(e) => {
            const nextDiv = e.target.value;
            setForm((f) => {
              const compatible = matchingDivSpaces(nextDiv);
              const nextSp = compatible.some((s) => s.space_id === f.space_id)
                ? f.space_id
                : (compatible[0]?.space_id ?? "");
              return {
                ...f,
                division_id: nextDiv,
                space_id: nextSp,
                schedule_cron: nextSp ? f.schedule_cron : "",
                schedule_enabled: nextSp ? f.schedule_enabled : false,
              };
            });
          }}
        >
          {isPlatform && <option value="">Firmwide</option>}
          {divisions
            .filter((d) => isPlatform || adminDivisions.includes(d.division_id))
            .map((d) => (
              <option key={d.division_id} value={d.division_id}>
                {d.display_name}
              </option>
            ))}
        </select>
      </AdminField>
      <AdminField label="Delivery space">
        <select value={form.space_id} onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}>
          <option value="">None / choose at run time</option>
          {matchingDivSpaces(form.division_id).map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
            </option>
          ))}
        </select>
      </AdminField>
      <AdminField label="What the agent may use">
        <select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
          <option value="researcher">Search and read</option>
          <option value="analyst">Sandbox and this room's files</option>
          <option value="lead">All tools</option>
          <option value="reviewer">Read only, to check work</option>
        </select>
      </AdminField>
    </div>
  );
}

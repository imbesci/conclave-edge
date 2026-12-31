import { useRuleFilters } from "./hooks/useRuleFilters";
import { MaybeNumber } from "./MaybeNumber";
import { wordsOf, asPattern, sizeInWords } from "./approvals-helpers";
import { PickList, PickField } from "../pickers/AdmissionPicker";
import { AdminToggle } from "../shared/AdminToggle";
import { AdminFieldset, AdminField } from "../shared/AdminFields";
import { SIZES } from "./approvals-types";

export const RECIPIENTS = [2, 3, 5, 10, 25, 50, 100];
type RuleConditionsFieldsetProps = {
  groupOptions: (chosen: string[]) => { id: string; label: string }[];
  ruleFilters: ReturnType<typeof useRuleFilters>;
  domain: {} | undefined;
};
export function RuleConditionsFieldset({ groupOptions, ruleFilters, domain }: RuleConditionsFieldsetProps) {
  const { form, setForm, setRule } = ruleFilters;

  return (
    <AdminFieldset title="Only when… (leave as is for every time)">
      <AdminToggle
        checked={form.require_when_untrusted_only}
        onChange={(require_when_untrusted_only) => setForm((f) => ({ ...f, require_when_untrusted_only }))}
        label="The agent has read something from outside the firm"
      />
      <div className="form-row-2">
        <AdminField label="It goes to">
          <MaybeNumber
            none="Any number of people"
            presets={RECIPIENTS}
            words={(n) => `${n} people or more`}
            value={form.arg_rules.min_recipients}
            onChange={(n) => setRule("min_recipients", n)}
          />
        </AdminField>
        <AdminField label="It is">
          <MaybeNumber
            none="Any size"
            presets={SIZES}
            words={(n) => `${sizeInWords(n)} or more`}
            value={form.arg_rules.min_bytes}
            onChange={(n) => setRule("min_bytes", n)}
          />
        </AdminField>
        <PickField label="Somebody it goes to">
          <select
            aria-label="Where it goes"
            value={domain === undefined ? "" : domain === true ? "any" : "one"}
            onChange={(e) => setRule("external_domain", { any: true, one: "" }[e.target.value])}
          >
            <option value="">Can be anybody</option>
            <option value="any">Has an email address</option>
            <option value="one">Has an address at…</option>
          </select>
          {typeof domain === "string" && (
            <input
              className="field-input"
              aria-label="Email domain"
              required
              value={domain}
              onChange={(e) => setRule("external_domain", e.target.value.trim())}
              placeholder="example.com"
            />
          )}
        </PickField>
        <AdminField
          label="The subject has the words"
          hint={
            wordsOf(form.arg_rules.subject_regex) === null
              ? `Now the pattern ${String(form.arg_rules.subject_regex)}. Typing here replaces it.`
              : undefined
          }
        >
          <input
            maxLength={90}
            value={wordsOf(form.arg_rules.subject_regex) ?? ""}
            onChange={(e) => setRule("subject_regex", e.target.value ? asPattern(e.target.value) : undefined)}
            placeholder="term sheet"
          />
        </AdminField>
      </div>
      <PickField label="The agent has read content of">
        <PickList
          label="Groups"
          options={groupOptions(form.label_groups)}
          value={form.label_groups}
          onChange={(label_groups) => setForm((f) => ({ ...f, label_groups }))}
          empty="The directory has no groups to choose from."
        />
      </PickField>
    </AdminFieldset>
  );
}

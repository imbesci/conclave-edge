import { Button } from "@/components/ui/Button";
import { spendApi } from "@/lib/account/access";
import { cn } from "@/lib/utils";
import { Pencil } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { whole, cents } from "./spend-types";

export const capUsd = (n: number) => (Number.isInteger(n) ? whole.format(n) : cents.format(n));
type SpendCapFormProps = {
  name: string;
  cap: number | undefined;
  spent: number;
  small: boolean;
  mayEdit: boolean;
  full: boolean;
  near: boolean;
  setValue: Dispatch<SetStateAction<string | null>>;
  words: string;
};
function SpendCapForm({ name, cap, spent, small, mayEdit, full, near, setValue, words }: SpendCapFormProps) {
  return (
    <div
      className={cn(
        "col-span-full flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-[var(--muted-text)]",
        !small && "mt-3.5",
      )}
    >
      {!small && cap !== undefined && (
        <div
          className="mb-1 h-1.5 flex-[1_0_100%] overflow-hidden rounded-full bg-[var(--seg)]"
          role="meter"
          aria-label={`Spent of the cap for ${name}`}
          aria-valuemin={0}
          aria-valuemax={cap}
          aria-valuenow={Math.min(spent, cap)}
        >
          <i
            className={cn(
              "block h-full rounded-[inherit]",
              full ? "bg-[var(--destructive)]" : near ? "bg-[#d97706]" : "bg-[var(--brand-accent)]",
            )}
            style={{ width: `${cap ? Math.min(spent / cap, 1) * 100 : 100}%` }}
          />
        </div>
      )}
      <span className={cn((full || near) && "state !whitespace-normal", full ? "is-bad" : near && "is-warn")}>
        {!small && cap ? `${Math.round((spent / cap) * 100)}% ` : ""}
        {words}
      </span>
      {mayEdit && (
        <button
          type="button"
          className="icon-tiny"
          title="Change the cap"
          aria-label={`Change the cap for ${name}`}
          onClick={() => setValue(String(cap))}
        >
          <Pencil size={13} />
        </button>
      )}
    </div>
  );
}
type SpendLimitFormProps = {
  name: string;
  small: boolean;
  value: string;
  setValue: Dispatch<SetStateAction<string | null>>;
  saving: boolean;
  save: () => Promise<undefined>;
};

function SpendLimitForm({ name, small, value, setValue, saving, save }: SpendLimitFormProps) {
  return (
    <form
      className={cn("col-span-full flex items-center gap-1", !small && "mt-3.5")}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className="relative">
        <span
          aria-hidden
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--muted-text)]"
        >
          $
        </span>
        <input
          autoFocus
          inputMode="decimal"
          className="h-[30px] w-28 rounded-lg border border-[var(--input)] bg-[var(--card)] pl-[22px] pr-2 text-[13px] text-[var(--text)]"
          aria-label={`Monthly cap for ${name} in dollars`}
          placeholder="No cap"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setValue(null)}
        />
      </label>
      <Button type="submit" size="sm" variant="accent" disabled={saving}>
        Save
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setValue(null)}>
        Cancel
      </Button>
    </form>
  );
}

export function Cap({
  name,
  scope,
  cap,
  spent,
  now,
  small = false,
  mayEdit,
  onSaved,
}: {
  name: string;
  scope: string;
  cap: number | undefined;
  spent: number;
  now: boolean;
  small?: boolean;
  mayEdit: boolean;
  onSaved: () => Promise<void>;
}) {
  const full = cap !== undefined && spent >= cap;
  const near = cap !== undefined && !full && spent >= cap * 0.8;
  const [value, setValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const text = value!.replace(/[$,\s]/g, "");
    const n = text === "" ? null : Number(text);
    if (n !== null && !(n >= 0)) return void toast.error("Give the cap as an amount in dollars, like 2500.");
    setSaving(true);
    try {
      await spendApi.setCap(scope, n);
      await onSaved();
      setValue(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  if (value !== null)
    return (
      <SpendLimitForm
        name={name}
        small={small}
        value={value}
        setValue={setValue}
        saving={saving}
        save={save}
      />
    );
  if (cap === undefined && mayEdit)
    return (
      <div
        className={cn(
          "col-span-full flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-[var(--muted-text)]",
          !small && "mt-3.5",
        )}
      >
        <button type="button" className="link-btn" onClick={() => setValue("")}>
          Set a monthly cap
        </button>
      </div>
    );
  const words =
    cap === undefined
      ? "No cap"
      : full && now
        ? `Cap of ${capUsd(cap)} reached. New runs can’t start.`
        : `${small ? "Cap" : "of a cap of"} ${capUsd(cap)} a month`;
  return (
    <SpendCapForm
      name={name}
      cap={cap}
      spent={spent}
      small={small}
      mayEdit={mayEdit}
      full={full}
      near={near}
      setValue={setValue}
      words={words}
    />
  );
}

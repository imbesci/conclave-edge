import { ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { spendApi, type Spend, type SpendLine } from "@/lib/access";
import { cn } from "@/lib/utils";
import { Button } from "../ui/primitives";

const FIRM = "*";
const whole = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usd = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : n >= 1000 ? whole.format(n) : cents.format(n));
const capUsd = (n: number) => (Number.isInteger(n) ? whole.format(n) : cents.format(n));
const runs = (n: number) => (n === 1 ? "1 run" : `${n.toLocaleString()} runs`);

const thisMonth = () => new Date().toISOString().slice(0, 7);
function shift(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1 + by, 1)).toISOString().slice(0, 7);
}
const utc = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", ...options });
const monthName = (month: string) => utc(`${month}-01`, { month: "long", year: "numeric" });

type By = "divisions" | "people" | "models";

type SpendBreakdownSectionProps = {
  month: string;
  data: Spend;
  load: () => Promise<void>;
  by: By;
  setBy: Dispatch<SetStateAction<By>>;
  now: boolean;
  lines: SpendLine[];
  most: number;
};

function SpendBreakdownSection({
  month,
  data,
  load,
  by,
  setBy,
  now,
  lines,
  most,
}: SpendBreakdownSectionProps) {
  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <div className="seg" role="group" aria-label="Show spend by">
          {(["divisions", "people", "models"] as const).map((b) => (
            <button
              key={b}
              type="button"
              className={cn(b === by && "on")}
              aria-pressed={b === by}
              onClick={() => setBy(b)}
            >
              {b[0]!.toUpperCase() + b.slice(1)}
            </button>
          ))}
        </div>
      </div>
      {lines.length ? (
        <div className="row-list">
          {lines.map((l) => (
            <div
              key={l.id ?? ""}
              className="list-row grid min-h-[44px] grid-cols-[minmax(120px,220px)_minmax(60px,1fr)_84px_84px] items-center gap-x-4 gap-y-1 !py-[9px] text-[13px] max-[760px]:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              <span className="truncate font-medium">{l.name}</span>
              <span className="h-1.5 max-[760px]:hidden" aria-hidden>
                <i
                  className="block h-full rounded-r bg-[var(--brand-accent)]"
                  style={{ width: `${most ? (l.usd / most) * 100 : 0}%` }}
                />
              </span>
              <span className="lbl text-right tabular-nums">{runs(l.runs)}</span>
              <span className="text-right font-medium tabular-nums">{usd(l.usd)}</span>
              {by === "divisions" && l.id && (data.can_set_caps || data.caps[l.id] !== undefined) && (
                <Cap
                  small
                  name={l.name}
                  scope={l.id}
                  cap={data.caps[l.id]}
                  spent={l.usd}
                  now={now}
                  mayEdit={data.can_set_caps}
                  onSaved={load}
                />
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="lbl">Nothing was spent in {monthName(month)}.</p>
      )}
    </section>
  );
}

export function AdminSpendTab() {
  const asked = useRef("");
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Spend | null>(null);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    asked.current = month;
    try {
      const got = await spendApi.month(month);
      if (asked.current !== month) return;
      setData(got);
      setProblem("");
    } catch (err) {
      if (asked.current === month) setProblem((err as Error).message);
    }
  }, [month]);
  useEffect(() => void load(), [load]);
  const [by, setBy] = useState<By>("divisions");
  if (problem)
    return (
      <div className="page-empty" role="alert">
        <h2>Spend didn’t load</h2>
        <p>{problem}</p>
        <Button onClick={() => void load()}>Try again</Button>
      </div>
    );
  if (!data) return <div className="lbl">Loading…</div>;
  const now = month === thisMonth();
  const cap = data.caps[FIRM];
  const divisions: SpendLine[] = [
    ...data.divisions,
    ...data.all_divisions
      .filter((d) => !data.divisions.some((x) => x.id === d.id))
      .map((d) => ({ ...d, usd: 0, runs: 0 })),
  ];
  const lines = by === "divisions" ? divisions : data[by];
  const most = Math.max(...lines.map((l) => l.usd), 0);
  return (
    <div
      className="flex flex-col gap-6 aria-busy:opacity-60"
      data-testid="conclave-admin-spend-tab"
      aria-busy={data.month !== month}
    >
      <div className="-ml-2 flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Month before"
          title="Month before"
          onClick={() => setMonth(shift(month, -1))}
        >
          <ChevronLeft size={16} />
        </Button>
        <strong
          className="min-w-[132px] text-center text-[14.5px] font-semibold tracking-[-0.01em]"
          aria-live="polite"
        >
          {monthName(month)}
        </strong>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Month after"
          title="Month after"
          disabled={now}
          onClick={() => setMonth(shift(month, 1))}
        >
          <ChevronRight size={16} />
        </Button>
      </div>

      <section className="grid grid-cols-[minmax(220px,280px)_minmax(0,1fr)] items-end gap-x-12 gap-y-5 max-[760px]:grid-cols-1 max-[760px]:gap-9">
        <div className="flex flex-col gap-1 self-start">
          <span
            className="text-[38px] font-semibold leading-[1.1] tracking-[-0.035em]"
            data-testid="spend-total"
          >
            {usd(data.usd)}
          </span>
          <span className="lbl">
            {runs(data.runs)} · {usd(data.last_month_usd)} the month before
          </span>
          {data.whole_firm && (
            <Cap
              name="the firm"
              scope={FIRM}
              cap={cap}
              spent={data.usd}
              now={now}
              mayEdit={data.can_set_caps}
              onSaved={load}
            />
          )}
        </div>
        <Days month={data.month} days={data.days} />
      </section>

      <SpendBreakdownSection
        month={month}
        data={data}
        load={load}
        by={by}
        setBy={setBy}
        now={now}
        lines={lines}
        most={most}
      />
    </div>
  );
}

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

function Cap({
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

function Days({ month, days }: { month: string; days: Spend["days"] }) {
  const [at, setAt] = useState<number | null>(null);
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  const spent = new Map(days.map((d) => [Number(d.day.slice(8, 10)), d.usd]));
  const all = Array.from({ length: count }, (_, i) => spent.get(i + 1) ?? 0);
  const top = Math.max(...all);
  const label = (i: number) =>
    utc(`${month}-${String(i + 1).padStart(2, "0")}`, { day: "numeric", month: "short" });

  return (
    <figure className="m-0 min-w-0" aria-label={`Spend per day in ${monthName(month)}`}>
      <div
        className="relative flex h-[132px] border-b border-[var(--line-strong)] hover:[&_.day-bar:not(.is-on)]:opacity-45"
        onMouseLeave={() => setAt(null)}
      >
        {top > 0 && at === null && (
          <span
            className="lbl absolute -top-5 -translate-x-1/2 tabular-nums"
            style={{ left: `${((all.indexOf(top) + 0.5) / count) * 100}%` }}
          >
            {usd(top)}
          </span>
        )}
        {all.map((v, i) => (
          <div
            key={i}
            className="flex flex-1 items-end justify-center px-px"
            role="img"
            aria-label={`${label(i)}: ${usd(v)}`}
            onMouseEnter={() => setAt(i)}
          >
            <i
              className={cn("day-bar w-full max-w-6 rounded-t bg-[var(--brand-accent)]", at === i && "is-on")}
              style={{ height: v ? `max(2px, ${(v / top) * 100}%)` : 0 }}
            />
          </div>
        ))}
        {at !== null && (
          <div
            className="pointer-events-none absolute bottom-[calc(100%+6px)] z-[2] flex items-baseline gap-2 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--popover)] px-2.5 py-1.5 text-[12.5px] shadow-[var(--shadow-float)]"
            style={{
              left: `${((at + 0.5) / count) * 100}%`,
              translate: at < 4 ? "-16px" : at > count - 5 ? "calc(-100% + 16px)" : "-50%",
            }}
          >
            <strong>{usd(all[at]!)}</strong>
            <span className="text-[var(--muted-text)]">{label(at)}</span>
          </div>
        )}
      </div>
      <figcaption className="lbl flex justify-between pt-1.5" aria-hidden>
        <span>{label(0)}</span>
        <span>{label(Math.floor(count / 2))}</span>
        <span>{label(count - 1)}</span>
      </figcaption>
    </figure>
  );
}

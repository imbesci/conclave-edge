import { ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { spendApi, type Spend, type SpendLine } from "@/lib/access";
import { cn } from "@/lib/utils";
import { Button } from "../ui/primitives";
import "./spend.css";

const FIRM = "*";
const whole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usd = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : n >= 1000 ? whole.format(n) : cents.format(n));
/** A cap is a round number somebody chose, so it shows without cents unless they gave some. */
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

/** What the agents cost this month, who it went to, and the caps on it. */
export function AdminSpendTab() {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Spend | null>(null);
  const [problem, setProblem] = useState("");
  const [by, setBy] = useState<By>("divisions");

  const load = useCallback(async () => {
    try {
      setData(await spendApi.month(month));
      setProblem("");
    } catch (err) {
      setProblem((err as Error).message);
    }
  }, [month]);
  useEffect(() => {
    let current = true;
    spendApi.month(month).then(
      (d) => {
        if (!current) return;
        setData(d);
        setProblem("");
      },
      (err: Error) => current && setProblem(err.message),
    );
    return () => {
      current = false;
    };
  }, [month]);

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
  // Divisions that have spent nothing still show, so a cap can be set before they start.
  const divisions: SpendLine[] = [
    ...data.divisions,
    ...data.all_divisions
      .filter((d) => !data.divisions.some((x) => x.id === d.id))
      .map((d) => ({ ...d, usd: 0, runs: 0 })),
  ];
  const lines = by === "divisions" ? divisions : data[by];
  const most = Math.max(...lines.map((l) => l.usd), 0);

  return (
    <div className="spend" data-testid="conclave-admin-spend-tab" aria-busy={data.month !== month}>
      <div className="spend-month">
        <Button variant="ghost" size="icon" aria-label="Month before" title="Month before" onClick={() => setMonth(shift(month, -1))}>
          <ChevronLeft size={16} />
        </Button>
        <strong aria-live="polite">{monthName(month)}</strong>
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

      <section className="spend-top">
        <div className="spend-total">
          <span className="spend-figure" data-testid="spend-total">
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

      <section className="page-sec">
        <div className="page-sec-head">
          <div className="seg" role="group" aria-label="Show spend by">
            {(["divisions", "people", "models"] as const).map((b) => (
              <button key={b} type="button" className={cn(b === by && "on")} aria-pressed={b === by} onClick={() => setBy(b)}>
                {b[0]!.toUpperCase() + b.slice(1)}
              </button>
            ))}
          </div>
        </div>
        {lines.length ? (
          <div className="row-list">
            {lines.map((l) => (
              <div key={l.id ?? ""} className="list-row spend-line">
                <span className="spend-name truncate">{l.name}</span>
                <span className="spend-bar" aria-hidden>
                  <i style={{ width: `${most ? (l.usd / most) * 100 : 0}%` }} />
                </span>
                <span className="lbl spend-runs">{runs(l.runs)}</span>
                <span className="spend-usd">{usd(l.usd)}</span>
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
    </div>
  );
}

/** The cap on a month: how much of it is used, and changing it. */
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
  const [value, setValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const full = cap !== undefined && spent >= cap;
  const near = cap !== undefined && !full && spent >= cap * 0.8;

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
        className={cn("cap-form", small && "is-small")}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label>
          <span aria-hidden>$</span>
          <input
            autoFocus
            inputMode="decimal"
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
      <div className={cn("cap", small && "is-small")}>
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
    <div className={cn("cap", small && "is-small", full && "is-full", near && "is-near")}>
      {!small && cap !== undefined && (
        <div
          className="cap-meter"
          role="meter"
          aria-label={`Spent of the cap for ${name}`}
          aria-valuemin={0}
          aria-valuemax={cap}
          aria-valuenow={Math.min(spent, cap)}
        >
          <i style={{ width: `${cap ? Math.min(spent / cap, 1) * 100 : 100}%` }} />
        </div>
      )}
      <span className={cn("cap-words", (full || near) && "state", full ? "is-bad" : near && "is-warn")}>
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

/** One bar per day of the month. */
function Days({ month, days }: { month: string; days: Spend["days"] }) {
  const [at, setAt] = useState<number | null>(null);
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  const spent = new Map(days.map((d) => [Number(d.day.slice(8, 10)), d.usd]));
  const all = Array.from({ length: count }, (_, i) => spent.get(i + 1) ?? 0);
  const top = Math.max(...all);
  const label = (i: number) => utc(`${month}-${String(i + 1).padStart(2, "0")}`, { day: "numeric", month: "short" });

  return (
    <figure className="days" aria-label={`Spend per day in ${monthName(month)}`}>
      <div className="days-plot" onMouseLeave={() => setAt(null)}>
        {top > 0 && at === null && (
          <span className="days-top lbl" style={{ left: `${((all.indexOf(top) + 0.5) / count) * 100}%` }}>
            {usd(top)}
          </span>
        )}
        {all.map((v, i) => (
          <div
            key={i}
            className={cn("day", at === i && "on")}
            role="img"
            aria-label={`${label(i)}: ${usd(v)}`}
            onMouseEnter={() => setAt(i)}
          >
            <i style={{ height: v ? `max(2px, ${(v / top) * 100}%)` : 0 }} />
          </div>
        ))}
        {at !== null && (
          <div
            className="days-tip"
            style={{ left: `${((at + 0.5) / count) * 100}%`, translate: at < 4 ? "-16px" : at > count - 5 ? "calc(-100% + 16px)" : "-50%" }}
          >
            <strong>{usd(all[at]!)}</strong>
            <span>{label(at)}</span>
          </div>
        )}
      </div>
      <figcaption className="days-axis lbl" aria-hidden>
        <span>{label(0)}</span>
        <span>{label(Math.floor(count / 2))}</span>
        <span>{label(count - 1)}</span>
      </figcaption>
    </figure>
  );
}

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";

import { spendApi, type Spend, type SpendLine } from "@/lib/account/access";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import type { By } from "./spend-types";
import { monthName, runs, usd, utc } from "./spend-helpers";
import { Cap } from "./Cap";
import { SpendBreakdownSection } from "./SpendBreakdownSection";

const FIRM = "*";
const thisMonth = () => new Date().toISOString().slice(0, 7);
function shift(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1 + by, 1)).toISOString().slice(0, 7);
}
type SpendOverviewProps = {
  month: string;
  setMonth: Dispatch<SetStateAction<string>>;
  data: Spend;
  load: () => Promise<void>;
  by: By;
  setBy: Dispatch<SetStateAction<By>>;
  now: boolean;
  cap: number;
  lines: SpendLine[];
  most: number;
};

function SpendOverview({
  month,
  setMonth,
  data,
  load,
  by,
  setBy,
  now,
  cap,
  lines,
  most,
}: SpendOverviewProps) {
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
    <SpendOverview
      month={month}
      setMonth={setMonth}
      data={data}
      load={load}
      by={by}
      setBy={setBy}
      now={now}
      cap={cap}
      lines={lines}
      most={most}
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

import { Download, Plus, Trash2, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useFeature } from "@/lib/feature-flags";
import type { ScenarioChartDoc, ScenarioDocument } from "@/lib/scenarios";
import { Button, Input } from "../../ui/primitives";

import { CommitBox, Field, NumberBox, Section, Select, Switch } from "./controls";
import { type Builder, useBuilder } from "./context";
import { coerceDocument, isNumeric, setPeriodCount, toSlug } from "./model";

const TEXTAREA =
  "w-full rounded-lg border border-[var(--input)] bg-[var(--card)] px-2.5 py-2 text-[13px] text-[var(--text)] font-[inherit]";

function About() {
  const b = useBuilder();
  const agentsOn = useFeature("calculators");
  return (
    <Section title="About">
      <div className="cb-card flex flex-col gap-3">
        <Field label="Description">
          <textarea
            rows={2}
            className={TEXTAREA}
            value={b.doc.description ?? ""}
            maxLength={1000}
            placeholder="What it works out, and the method it follows"
            onChange={(e) => b.changeDoc((d) => ({ ...d, description: e.target.value }))}
          />
        </Field>
        {!b.inRoom && (
          <>
            <div className="grid grid-cols-3 gap-2.5 max-sm:grid-cols-1">
              <Field label="Category">
                <Input
                  value={b.details.category}
                  maxLength={60}
                  placeholder="Funds, Credit, Valuation"
                  onChange={(e) => b.patchDetails({ category: e.target.value })}
                />
              </Field>
              <Field label="Tags, separated by commas">
                <Input
                  value={b.details.tags}
                  placeholder="fund, waterfall, carry"
                  onChange={(e) => b.patchDetails({ tags: e.target.value })}
                />
              </Field>
              <Field label="Short name in links">
                <Input
                  value={b.details.slug}
                  maxLength={48}
                  spellCheck={false}
                  onChange={(e) => b.patchDetails({ slug: e.target.value })}
                />
              </Field>
            </div>
            <div className="flex flex-col gap-2.5 border-t border-[var(--line)] pt-3">
              <Switch
                checked={b.details.agentDiscoverable}
                label="Let agents use this calculator in my chats"
                onChange={(on) => b.patchDetails({ agentDiscoverable: on })}
              />
              {!agentsOn && (
                <span className="text-[12.5px] text-[var(--muted-text)]">
                  Calculators for agents are switched off by your administrator. This takes effect once they
                  are on.
                </span>
              )}
              {b.details.agentDiscoverable && (
                <Field label="When should an agent use it?">
                  <Input
                    value={b.details.whenToUse}
                    maxLength={400}
                    placeholder="Whenever someone asks for net LP returns or carry drag on Fund IV"
                    onChange={(e) => b.patchDetails({ whenToUse: e.target.value })}
                  />
                </Field>
              )}
            </div>
          </>
        )}
      </div>
    </Section>
  );
}

function Periods() {
  const b = useBuilder();
  const periods = b.doc.periods;
  return (
    <Section title="Periods" hint="For schedules worked out year by year or quarter by quarter">
      <div className="cb-card flex flex-col gap-3">
        <Switch
          checked={Boolean(periods)}
          label="Work out a value for each period"
          onChange={(on) => b.changeDoc((d) => setPeriodCount(d, on ? 5 : 0))}
        />
        {periods && (
          <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2.5 max-sm:grid-cols-1">
            <Field label="How many">
              <CommitBox
                className="text-right tabular-nums"
                inputMode="numeric"
                value={String(periods.count)}
                onCommit={(text) => {
                  const n = Math.round(Number(text));
                  if (Number.isFinite(n) && n >= 1) b.changeDoc((d) => setPeriodCount(d, n));
                }}
              />
            </Field>
            <Field label="Their names, separated by commas">
              <CommitBox
                value={periods.labels.join(", ")}
                onCommit={(text) => {
                  const typed = text.split(",").map((s) => s.trim());
                  b.changeDoc((d) => ({
                    ...d,
                    periods: {
                      count: periods.count,
                      labels: periods.labels.map((_, k) => typed[k] || `Period ${k + 1}`),
                    },
                  }));
                }}
              />
            </Field>
          </div>
        )}
      </div>
    </Section>
  );
}

type ExtraTableCardProps = {
  b: Builder;
  doc: ScenarioDocument;
  drawable: (over: string) => { value: string; label: string }[];
  overOptions: { value: string; label: string }[];
  setChart: (index: number, patch: Partial<ScenarioChartDoc>) => void;
  addChart: () => void;
};

function ExtraTableCard({ b, doc, drawable, overOptions, setChart, addChart }: ExtraTableCardProps) {
  return (
    <div className="cb-card flex flex-col gap-2.5">
      {(doc.charts ?? []).map((chart, index) => (
        <div
          key={index}
          className="grid grid-cols-[minmax(0,1fr)_100px_150px_150px_32px] items-end gap-2 max-sm:grid-cols-2"
        >
          <Field label="Chart title">
            <Input
              value={chart.title}
              maxLength={80}
              onChange={(e) => setChart(index, { title: e.target.value })}
            />
          </Field>
          <Field label="Kind">
            <Select
              value={chart.type}
              options={[
                { value: "line", label: "Line" },
                { value: "bar", label: "Bars" },
              ]}
              onChange={(type) => setChart(index, { type })}
            />
          </Field>
          <Field label="Along the bottom">
            <Select
              value={chart.over}
              options={overOptions}
              onChange={(over) =>
                setChart(index, { over, show: [drawable(over)[0]?.value ?? ""].filter(Boolean) })
              }
            />
          </Field>
          <Field label={chart.show.length > 1 ? `Showing (and ${chart.show.length - 1} more)` : "Showing"}>
            <Select
              value={chart.show[0] ?? ""}
              options={drawable(chart.over)}
              onChange={(name) =>
                setChart(index, { show: [name, ...chart.show.slice(1).filter((n) => n !== name)] })
              }
            />
          </Field>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Remove chart"
            onClick={() =>
              b.changeDoc((d) => ({ ...d, charts: (d.charts ?? []).filter((_, i) => i !== index) }))
            }
          >
            <Trash2 size={13} />
          </Button>
        </div>
      ))}
      <button
        type="button"
        className="cb-link self-start"
        disabled={(doc.charts?.length ?? 0) >= 4 || !overOptions.length}
        onClick={addChart}
      >
        <Plus size={12} className="inline -mt-px" /> Add chart
      </button>
    </div>
  );
}

function Extras() {
  const b = useBuilder();
  const { doc } = b;
  const scalars = doc.inputs.filter((i) => !i.per_period && i.type !== "date");
  const numbers = scalars.filter((i) => isNumeric(i.type));
  const results = doc.outputs.map((o) => ({ value: o.name, label: o.label }));
  const eachPeriod = doc.formulas
    .filter((f) => b.perPeriod.has(f.name) && f.format !== "yes_no" && f.format !== "date")
    .map((f) => ({ value: f.name, label: f.label }));
  const drawable = (over: string) => (over === "periods" ? eachPeriod : results);
  const axes = scalars.map((i) => ({ value: i.name, label: i.label }));
  const s = doc.sensitivity;
  const canGrid = scalars.length >= 2 && doc.outputs.length >= 1;
  const side = (input: string) => ({ input }) as NonNullable<typeof s>["rows"];
  const overOptions = [
    ...(doc.periods && eachPeriod.length ? [{ value: "periods", label: "Periods" }] : []),
    ...(results.length ? numbers.map((i) => ({ value: i.name, label: i.label })) : []),
  ];
  const setChart = (index: number, patch: Partial<ScenarioChartDoc>) =>
    b.changeDoc((d) => ({
      ...d,
      charts: (d.charts ?? []).map((c, i) => (i === index ? { ...c, ...patch } : c)),
    }));
  const addChart = () => {
    const over = overOptions[0]!.value;
    const first = drawable(over)[0]!;
    b.changeDoc((d) => ({
      ...d,
      charts: [...(d.charts ?? []), { title: first.label, type: "line", over, show: [first.value] }],
    }));
  };

  return (
    <Section title="Table and charts" hint="Shown under the results when the calculator is used">
      <div className="cb-card flex flex-col gap-3">
        <Switch
          checked={Boolean(s)}
          disabled={!s && !canGrid}
          label="Show how one result moves with two inputs"
          onChange={(on) =>
            b.changeDoc((d) => {
              if (on)
                return {
                  ...d,
                  sensitivity: {
                    output: d.outputs[0]!.name,
                    rows: side(scalars[0]!.name),
                    columns: side(scalars[1]!.name),
                  },
                };
              const next = { ...d };
              delete next.sensitivity;
              return next;
            })
          }
        />
        {!s && !canGrid && (
          <span className="text-[12.5px] text-[var(--muted-text)]">Needs two inputs and one result.</span>
        )}
        {s && (
          <div className="grid grid-cols-3 gap-2.5 max-sm:grid-cols-1">
            <Field label="Result">
              <Select
                value={s.output}
                options={results}
                onChange={(output) => b.changeDoc((d) => ({ ...d, sensitivity: { ...s, output } }))}
              />
            </Field>
            {(["rows", "columns"] as const).map((where) => (
              <Field key={where} label={where === "rows" ? "Down the side" : "Across the top"}>
                <Select
                  value={s[where].input}
                  options={axes}
                  onChange={(input) =>
                    b.changeDoc((d) => ({ ...d, sensitivity: { ...s, [where]: side(input) } }))
                  }
                />
              </Field>
            ))}
          </div>
        )}
      </div>
      <ExtraTableCard
        b={b}
        doc={doc}
        drawable={drawable}
        overOptions={overOptions}
        setChart={setChart}
        addChart={addChart}
      />
    </Section>
  );
}

function AsFile() {
  const b = useBuilder();
  const [text, setText] = useState<string | null>(null);
  const [from, setFrom] = useState(b.doc);
  const untouched = text !== null && text === JSON.stringify(from, null, 2);
  useEffect(() => {
    if (text === null || from === b.doc || !untouched) return;
    setFrom(b.doc);
    setText(JSON.stringify(b.doc, null, 2));
  }, [b.doc, from, text, untouched]);
  const [error, setError] = useState("");
  const take = (raw: string, from: string): boolean => {
    try {
      const doc = coerceDocument(JSON.parse(raw));
      if (!doc) throw new Error("That is not a calculator.");
      b.replaceDoc(doc);
      b.select(null);
      toast.success(from);
      return true;
    } catch (err) {
      setError((err as Error).message || "That file could not be read.");
      return false;
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(b.doc, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), {
      href: url,
      download: `${toSlug(b.doc.title)}.scenario.json`,
    }).click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (
    <Section title="As a file">
      <div className="cb-card flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={download}>
            <Download size={12} /> Download
          </Button>
          <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 text-xs font-medium hover:bg-[var(--accent)]">
            <Upload size={12} /> Replace from a file
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void file.text().then((raw) => take(raw, `Loaded ${file.name}`) && setText(null));
              }}
            />
          </label>
          <Button
            size="sm"
            variant="ghost"
            data-testid="builder-edit-json"
            onClick={() => {
              setError("");
              setFrom(b.doc);
              setText(text === null ? JSON.stringify(b.doc, null, 2) : null);
            }}
          >
            {text === null ? "Edit as text" : "Close the text"}
          </Button>
        </div>
        {error && <div className="alert-box">{error}</div>}
        {text !== null && (
          <>
            {from !== b.doc && (
              <div className="text-[12.5px] text-[var(--warn-ink)]">
                The calculator was changed elsewhere after this text was opened. Applying the text replaces
                those changes.
              </div>
            )}
            <textarea
              rows={20}
              spellCheck={false}
              aria-label="Calculator as text"
              className={`${TEXTAREA} font-mono !text-[12px] leading-[1.5]`}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div>
              <Button
                size="sm"
                variant="accent"
                onClick={() => {
                  setError("");
                  if (take(text, "Applied the text")) setText(null);
                }}
              >
                Apply
              </Button>
            </div>
          </>
        )}
      </div>
    </Section>
  );
}

export function DetailsTab() {
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="builder-details">
      <About />
      <Periods />
      <Extras />
      <AsFile />
    </div>
  );
}

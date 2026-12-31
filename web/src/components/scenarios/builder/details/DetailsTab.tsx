import { useFeature } from "@/lib/account/feature-flags";
import { Input } from "@/components/ui/Input";

import { CommitBox, Field, Section, Switch } from "../controls";
import { useBuilder } from "../context";
import { setPeriodCount } from "../model/periods";
import { TEXTAREA } from "./details-constants";
import { Extras } from "./Extras";
import { AsFile } from "./AsFile";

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

import { AlertTriangle, Calculator } from "lucide-react";
import { useState } from "react";

import { houseFigureLabel, type Calculation, type HouseFigure } from "@/lib/runs/calculations";
import { cn } from "@/lib/utils";
import { ScDialog } from "../../scenarios/shared/ScDialog";
import { SC_NUM_CELL, SC_TABLE, SC_TABLE_WRAP } from "../../scenarios/shared/scenario-styles";
import { Badge } from "../../ui/Badge";

const SHOWN = 3;

const nameOf = (c: Calculation) => `${c.title} v${c.version}${c.case ? ` · ${c.case}` : ""}`;

export function HouseFigureNotes({ figures }: { figures: HouseFigure[] }) {
  if (!figures.length) return null;
  return (
    <ul className="house-figures" data-testid="house-figures" aria-label="Figures to check">
      {figures.map((f) => (
        <li key={f.figure}>
          <AlertTriangle size={13} aria-hidden="true" />
          <span>
            <strong>
              {f.figure}
              {f.stated ? ` (${f.stated})` : ""}
            </strong>
            : {houseFigureLabel(f)}
            {f.title && <span className="lbl"> · {f.title}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function CalculationStrip({
  runs,
  more,
  onOpen,
}: {
  runs: Calculation[];
  more: number;
  onOpen: (run: Calculation) => void;
}) {
  const [all, setAll] = useState(false);
  if (!runs.length) return null;
  const hidden = runs.length - SHOWN;
  return (
    <div className="cite-strip answer-chips is-minimal" data-testid="answer-calculations">
      {(all ? runs : runs.slice(0, SHOWN)).map((c, i) => (
        <button
          key={c.run_id}
          type="button"
          className="cite-src is-minimal"
          title={`${nameOf(c)}: see inputs and results`}
          onClick={() => onOpen(c)}
        >
          <span className="cite-src-num is-calc">ƒ{i + 1}</span>
          <Calculator size={12} aria-hidden="true" />
          <span className="truncate">{nameOf(c)}</span>
          {c.inputs.some((x) => x.example) && <span className="cite-src-sec">example inputs</span>}
        </button>
      ))}
      {!all && hidden > 0 && (
        <button type="button" className="cite-more-pill" onClick={() => setAll(true)}>
          +{hidden} calculation{hidden === 1 ? "" : "s"}
        </button>
      )}
      {more > 0 && (all || hidden <= 0) && <span className="lbl">and {more} more</span>}
    </div>
  );
}

export function CalculationDialog({
  run,
  onClose,
  onOpenArtifact,
}: {
  run: Calculation | null;
  onClose: () => void;
  onOpenArtifact?: (artifactId: string) => void;
}) {
  if (!run) return null;
  const table = (heading: string, rows: { name: string; label: string; text: string; example?: boolean }[]) =>
    rows.length > 0 && (
      <div className={SC_TABLE_WRAP}>
        <table className={SC_TABLE}>
          <thead>
            <tr>
              <th scope="col">{heading}</th>
              <th scope="col" className="!text-right">
                Value
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td className="[overflow-wrap:anywhere]">
                  {r.label} {r.example && <Badge variant="outline">Example value</Badge>}
                </td>
                <td className={cn(SC_NUM_CELL, "!whitespace-normal [overflow-wrap:anywhere]")}>{r.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <ScDialog
      open
      onClose={onClose}
      title={run.title}
      icon={<Calculator size={16} />}
      ariaLabel={`How it was worked out: ${run.title}`}
      testId="calculation-dialog"
    >
      <div className="flex flex-col gap-3 mt-2">
        <div className="lbl flex flex-wrap items-center gap-1.5">
          <Badge variant="outline">Version {run.version}</Badge>
          {run.case && <Badge variant="outline">{run.case}</Badge>}
          <span>
            {run.source === "room" ? (
              "Calculator in this room"
            ) : (
              <>Shared calculator {run.slug && <code>{run.slug}</code>}</>
            )}
          </span>
        </div>
        {run.warnings?.map((w) => (
          <div key={w} className="alert-box">
            {w}
          </div>
        ))}
        {table("Result", run.results)}
        {table("Input", run.inputs)}
        {run.inputs.some((i) => i.example) && (
          <p className="lbl m-0">
            Nobody gave a value for the inputs marked as examples, so the calculator used its own starting
            ones.
          </p>
        )}
        {run.scenario_id && run.scenario_removed ? (
          <p className="lbl m-0">
            This calculator was removed from the room. The inputs and results above are kept from when it ran.
          </p>
        ) : run.scenario_id && onOpenArtifact ? (
          <button
            type="button"
            className="link-btn self-start"
            onClick={() => {
              onClose();
              onOpenArtifact(run.scenario_id!);
            }}
          >
            Open the calculator
          </button>
        ) : run.source === "library" && run.slug ? (
          <a className="link-btn self-start" href="/scenarios">
            Find it under Calculators
          </a>
        ) : null}
      </div>
    </ScDialog>
  );
}

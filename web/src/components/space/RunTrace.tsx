import { ChevronRight, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";

import { groupSteps, isStepRunning, type RunStep, type StepGroup } from "@/lib/run-steps";
import { cn, humanToolName } from "@/lib/utils";
import { Markdown } from "../viewers/Markdown";

function StepLine({ step, defaultOpen = false }: { step: RunStep; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const hasBody = Boolean(step.args || step.detail || step.error);
  const failed = step.status === "failed";
  return (
    <li className="trace-step">
      <button
        type="button"
        className="trace-step-head"
        disabled={!hasBody}
        aria-expanded={hasBody ? open : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="trace-step-name">{step.label || humanToolName(step.tool)}</span>
        {!open && step.args && <span className="trace-step-hint truncate">{step.args}</span>}
        {isStepRunning(step) && <Loader2 size={11} className="animate-spin" />}
        {failed && <span className="trace-failed">failed</span>}
      </button>
      {open && hasBody && (
        <div className="trace-step-body">
          {step.args && <pre className="mono">{step.args}</pre>}
          {step.detail && <pre className="mono">{step.detail}</pre>}
          {step.error && <pre className="mono trace-failed">{step.error}</pre>}
        </div>
      )}
    </li>
  );
}

function GroupLine({ group }: { group: StepGroup }) {
  const [open, setOpen] = useState(false);
  const n = group.steps.length;
  return (
    <div className="trace-group">
      <button
        type="button"
        className={cn("trace-line", group.running && "is-running")}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="trace-title truncate">{group.title}</span>
        {n > 1 && <span className="trace-count">{n} steps</span>}
        {group.failed > 0 && <span className="trace-failed">{group.failed} failed</span>}
        <ChevronRight size={13} className={cn("trace-chev", open && "open")} />
      </button>
      {open && (
        <ul className="trace-steps">
          {group.steps.map((s) => (
            <StepLine key={s.id} step={s} defaultOpen={n === 1} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function ThinkingLine({ text, live = false }: { text: string; live?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="trace-group">
      <button
        type="button"
        className={cn("trace-line", live && "is-running")}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="trace-title">{live ? "Thinking" : "Thought process"}</span>
        <ChevronRight size={13} className={cn("trace-chev", open && "open")} />
      </button>
      {open && (
        <div className="trace-thinking">
          <Markdown content={text} streaming={live} />
        </div>
      )}
    </div>
  );
}

/** What the agent did, one quiet line per stage. It looks the same during a run and after it. */
export function RunTrace({ steps }: { steps: RunStep[] }) {
  const groups = useMemo(() => groupSteps(steps), [steps]);
  if (groups.length === 0) return null;
  return (
    <div className="run-trace" data-testid="conclave-run-trace">
      {groups.map((g) => (
        <GroupLine key={g.id} group={g} />
      ))}
    </div>
  );
}

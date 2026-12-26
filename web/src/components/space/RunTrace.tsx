import {
  Brain,
  ChevronRight,
  Cpu,
  Database,
  FileCode2,
  FileSearch,
  GitBranch,
  Shapes,
  ShieldCheck,
  Sparkles,
  Terminal,
  Users,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState, type ReactNode } from "react";

import {
  ToolCallCard,
  ToolCallGroup,
  type ToolCallStatus,
} from "@/components/affectui/tool-call-card";
import { groupSteps, isStepRunning, type RunStep } from "@/lib/run-steps";
import { cn, humanToolName } from "@/lib/utils";
import { Markdown } from "../viewers/Markdown";

export function toolIconFor(tool: string): ReactNode {
  const prefix = tool.split(".")[0] ?? "";
  if (tool === "sandbox.python" || tool === "sandbox.exec") {
    return <Terminal size={13} />;
  }
  if (
    tool.startsWith("sandbox.office") ||
    tool.startsWith("sandbox.render") ||
    tool.startsWith("sandbox.export") ||
    tool.startsWith("artifacts.")
  ) {
    return <FileCode2 size={13} />;
  }
  if (prefix === "diagrams") return <Shapes size={13} />;
  if (prefix === "store1") return <Database size={13} />;
  if (prefix === "crm") return <Users size={13} />;
  if (prefix === "docs" || prefix === "room_files") return <FileSearch size={13} />;
  if (prefix === "delegate") return <GitBranch size={13} />;
  if (prefix === "memory") return <Sparkles size={13} />;
  if (prefix === "actions") return <ShieldCheck size={13} />;
  return <Cpu size={13} />;
}

export function toToolCallStatus(step: RunStep): ToolCallStatus {
  if (isStepRunning(step)) return "running";
  if (step.status === "failed" || step.error) return "error";
  return "success";
}

function StepCard({
  step,
  open,
  onOpenChange,
}: {
  step: RunStep;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const status = toToolCallStatus(step);
  return (
    <ToolCallCard
      name={step.label || humanToolName(step.tool)}
      icon={toolIconFor(step.tool)}
      status={status}
      args={step.args || undefined}
      result={step.detail || undefined}
      error={step.error || undefined}
      open={open}
      onOpenChange={onOpenChange}
      openOnError={false}
    />
  );
}

export function ThinkingLine({ text, live = false }: { text: string; live?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="reasoning-panel" data-testid="conclave-thinking-line">
      <button
        type="button"
        className="reasoning-trigger"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Brain size={13} className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">
          {live ? "Thinking" : "Thought process"}
        </span>
        <ChevronRight
          size={13}
          className={cn(
            "shrink-0 text-muted-foreground transition-transform duration-150",
            open && "rotate-90",
          )}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="reasoning-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={{ overflow: "hidden" }}
          >
            <div className="reasoning-body">
              <Markdown content={text} streaming={live} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** What the agent did — grouped into collapsible affectUI ToolCallCards with live timers and highlighted payloads. */
export function RunTrace({ steps }: { steps: RunStep[] }) {
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => groupSteps(steps), [steps]);
  if (groups.length === 0) return null;
  const setStepOpen = (id: string, open: boolean) =>
    setOpenSteps((prev) => (Boolean(prev[id]) === open ? prev : { ...prev, [id]: open }));
  return (
    <div className="run-trace" data-testid="conclave-run-trace">
      {groups.map((g) =>
        g.steps.length === 1 ? (
          <StepCard
            key={g.id}
            step={g.steps[0]!}
            open={Boolean(openSteps[g.steps[0]!.id])}
            onOpenChange={(next) => setStepOpen(g.steps[0]!.id, next)}
          />
        ) : (
          <ToolCallGroup
            key={g.id}
            label={g.title}
            runningLabel={`${g.title}…`}
            failedCount={g.failed}
            defaultOpen={g.steps.some((s) => Boolean(openSteps[s.id]))}
          >
            {g.steps.map((s) => (
              <StepCard
                key={s.id}
                step={s}
                open={Boolean(openSteps[s.id])}
                onOpenChange={(next) => setStepOpen(s.id, next)}
              />
            ))}
          </ToolCallGroup>
        ),
      )}
    </div>
  );
}

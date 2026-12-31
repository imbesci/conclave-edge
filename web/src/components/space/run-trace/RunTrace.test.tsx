import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { StreamActivity, TaskStep } from "@/lib/api";
import { mergeSteps, fromActivity, fromTaskStep, type RunStep } from "@/lib/runs/steps/run-step";
import { RunTrace } from "./RunTrace";

describe("RunTrace failed sandbox behavior", () => {
  it("reports a failed sandbox step collapsed without auto-expanding its traceback on transition", () => {
    const running: RunStep = {
      id: "s1",
      tool: "sandbox.python",
      label: "Run Python analysis in sandbox",
      status: "running",
      args: "code=1/0",
    };
    const { container, rerender } = render(<RunTrace steps={[running]} />);
    const btn = screen.getByRole("button", { name: /Run Python analysis in sandbox/i });
    expect(btn.getAttribute("aria-expanded")).toBe("false");

    const failed: RunStep = {
      ...running,
      status: "failed",
      detail: "exit 1",
      error: "Traceback (most recent call last):\nZeroDivisionError: division by zero",
    };
    rerender(<RunTrace steps={[failed]} />);

    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(btn.textContent).toContain("Failed");
    expect(container.querySelector(".ui-tool__sections")).toBeNull();

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(".ui-tool__sections")?.textContent).toContain("ZeroDivisionError");
  });

  it("stays collapsed across the live [failed] -> [failed, running] -> [failed, done] retry transition and announces failures", () => {
    const failedFirst: RunStep = {
      id: "s1",
      tool: "sandbox.python",
      label: "Run Python analysis in sandbox",
      status: "failed",
      args: "code=bad()",
      detail: "exit 1",
      error: "Traceback: NameError: name 'bad' is not defined",
    };
    const runningRetry: RunStep = {
      id: "s2",
      tool: "sandbox.python",
      label: "Run Python analysis in sandbox",
      status: "running",
      args: "code=print(42)",
    };
    const succeededRetry: RunStep = {
      ...runningRetry,
      status: "done",
      detail: "exit 0 · 42",
    };

    const { container, rerender } = render(<RunTrace steps={[failedFirst]} />);
    const singleBtn = screen.getByRole("button", { name: /Run Python analysis in sandbox/i });
    expect(singleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(singleBtn.textContent).toContain("Failed");
    expect(container.querySelector(".ui-tool__sections")).toBeNull();

    rerender(<RunTrace steps={[failedFirst, runningRetry]} />);
    const runningGroupBtn = screen.getByRole("button", { name: /Running Python/i });
    expect(runningGroupBtn.getAttribute("aria-expanded")).toBe("false");
    expect(runningGroupBtn.textContent).toContain("1 failed");
    expect(container.querySelector(".ui-tool-group__list")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("1 failed");

    rerender(<RunTrace steps={[failedFirst, succeededRetry]} />);
    const doneGroupBtn = screen.getByRole("button", { name: /Ran Python/i });
    expect(doneGroupBtn.getAttribute("aria-expanded")).toBe("false");
    expect(doneGroupBtn.textContent).toContain("1 failed");
    expect(container.querySelector(".ui-tool-group__list")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Ran Python, 1 failed");

    fireEvent.click(doneGroupBtn);
    expect(doneGroupBtn.getAttribute("aria-expanded")).toBe("true");
    const stepButtons = screen.getAllByRole("button", { name: /Run Python analysis in sandbox/i });
    expect(stepButtons).toHaveLength(2);
    expect(stepButtons[0]!.getAttribute("aria-expanded")).toBe("false");
    expect(stepButtons[0]!.textContent).toContain("Failed");
    expect(stepButtons[1]!.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".ui-tool__sections")).toBeNull();

    fireEvent.click(stepButtons[0]!);
    expect(stepButtons[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(".ui-tool__sections")?.textContent).toContain("NameError");
  });

  it("keeps a manually opened failed step open when a retry joins it into a group", () => {
    const failedFirst: RunStep = {
      id: "s1",
      tool: "sandbox.python",
      label: "Run Python analysis in sandbox",
      status: "failed",
      args: "code=bad()",
      error: "Traceback: KeyError: 'missing'",
    };
    const runningRetry: RunStep = {
      id: "s2",
      tool: "sandbox.python",
      label: "Run Python analysis in sandbox",
      status: "running",
      args: "code=ok()",
    };

    const { container, rerender } = render(<RunTrace steps={[failedFirst]} />);
    const singleBtn = screen.getByRole("button", { name: /Run Python analysis in sandbox/i });
    fireEvent.click(singleBtn);
    expect(singleBtn.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(".ui-tool__sections")?.textContent).toContain("KeyError");

    rerender(<RunTrace steps={[failedFirst, runningRetry]} />);
    const groupBtn = screen.getByRole("button", { name: /Running Python/i });
    expect(groupBtn.getAttribute("aria-expanded")).toBe("true");
    const stepButtons = screen.getAllByRole("button", { name: /Run Python analysis in sandbox/i });
    expect(stepButtons).toHaveLength(2);
    expect(stepButtons[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(stepButtons[1]!.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".ui-tool__sections")?.textContent).toContain("KeyError");

    fireEvent.click(stepButtons[0]!);
    expect(stepButtons[0]!.getAttribute("aria-expanded")).toBe("false");
    expect(groupBtn.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("RunTrace subagents", () => {
  const act = (step_id: string, over: Partial<StreamActivity> = {}): StreamActivity => ({
    step_id,
    tool: "docs.read",
    label: `Step ${step_id}`,
    role: "lead",
    status: "done",
    agent_task_id: "root",
    ...over,
  });
  const of = (task: string, role: string) => ({ agent_task_id: task, parent_task_id: "root", role });
  const mixed: StreamActivity[] = [
    act("r1", { label: "Look around" }),
    act("d1", {
      tool: "delegate.researcher",
      label: "Delegate to researcher",
      status: "running",
      child_task_id: "one",
      args_preview: "Find the covenants",
    }),
    act("d2", {
      tool: "delegate.analyst",
      label: "Delegate to analyst",
      status: "running",
      child_task_id: "two",
      args_preview: "Compare the margins",
    }),
    act("a1", { ...of("one", "researcher"), label: "Read filing A" }),
    act("b1", { ...of("two", "analyst"), tool: "sandbox.python", label: "Compute margins" }),
    act("a2", { ...of("one", "researcher"), label: "Read filing B" }),
    act("b2", {
      ...of("two", "analyst"),
      tool: "sandbox.export",
      label: "Save the table",
      status: "waiting",
    }),
    act("a3", {
      ...of("one", "researcher"),
      tool: "sandbox.python",
      label: "Check dates",
      status: "running",
    }),
  ];
  const saved = (a: StreamActivity): TaskStep => ({
    stepId: a.step_id,
    rootTaskId: "root",
    taskId: a.agent_task_id!,
    role: a.role,
    tool: a.tool,
    label: a.label,
    replaySafe: true,
    status: a.status as TaskStep["status"],
    argsPreview: a.args_preview,
    detail: a.detail,
    error: a.error,
    childTaskId: a.child_task_id ?? undefined,
  });
  const cards = () => screen.getAllByTestId("conclave-subagent");
  const head = (card: HTMLElement) => card.querySelector<HTMLElement>(".ui-tool-group__head")!;

  it.each([
    ["live", mixed.map(fromActivity)],
    ["saved", mixed.map(saved).map(fromTaskStep)],
    ["both", mergeSteps(mixed.map(saved).map(fromTaskStep), mixed.map(fromActivity))],
  ])("keeps the mixed steps of parallel subagents under their own cards (%s)", (_, steps) => {
    render(<RunTrace steps={steps} rootTaskId="root" />);
    expect(screen.getByRole("button", { name: /Look around/ })).toBeTruthy();
    const [one, two] = cards();
    expect(cards()).toHaveLength(2);
    expect(head(one!).textContent).toBe("ResearchFind the covenantsRunning· 3 steps");
    expect(head(two!).textContent).toBe("SandboxCompare the marginsWaiting for approval· 2 steps");
    expect(head(one!).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(/Read filing|Compute margins|Check dates/)).toBeNull();

    fireEvent.click(head(one!));
    expect(head(one!).getAttribute("aria-expanded")).toBe("true");
    const inside = within(one!);
    fireEvent.click(inside.getByRole("button", { name: /Read 2 sources|Searched research|Read/ }));
    expect(inside.getByText("Read filing A")).toBeTruthy();
    expect(inside.getByText("Read filing B")).toBeTruthy();
    expect(inside.getByText("Check dates")).toBeTruthy();
    expect(screen.queryByText("Compute margins")).toBeNull();
    fireEvent.click(head(two!));
    expect(within(two!).getByText("Compute margins")).toBeTruthy();
    expect(within(two!).queryByText("Check dates")).toBeNull();
    fireEvent.click(head(one!));
    expect(screen.queryByText("Check dates")).toBeNull();
  });

  it("holds the steps of a subagent whose start isn't known yet, and stays open once it is", () => {
    const steps = [
      act("r1", { label: "Look around" }),
      act("a1", { ...of("one", "researcher"), label: "Read filing A", status: "running" }),
    ];
    const { rerender } = render(<RunTrace steps={steps.map(fromActivity)} rootTaskId="root" />);
    expect(head(cards()[0]!).textContent).toBe("ResearchRunning· 1 step");
    fireEvent.click(head(cards()[0]!));
    expect(within(cards()[0]!).getByText("Read filing A")).toBeTruthy();

    rerender(<RunTrace steps={[...steps, mixed[1]!].map(fromActivity)} rootTaskId="root" />);
    expect(cards()).toHaveLength(1);
    expect(head(cards()[0]!).textContent).toContain("Find the covenants");
    expect(within(cards()[0]!).getByText("Read filing A")).toBeTruthy();
  });

  it("stays open when a queued subagent gets its turn, and closes for good", () => {
    const queued = act("d1", {
      tool: "delegate.researcher",
      label: "Delegate to researcher",
      status: "queued",
      args_preview: "Find the covenants",
    });
    const started = { ...queued, status: "running", child_task_id: "one" };
    const step = act("a1", { ...of("one", "researcher"), label: "Read filing A", status: "running" });
    const { rerender } = render(<RunTrace steps={[queued].map(fromActivity)} rootTaskId="root" />);
    const expanded = () => head(cards()[0]!).getAttribute("aria-expanded");
    expect(head(cards()[0]!).textContent).toBe("ResearchFind the covenantsQueued");
    fireEvent.click(head(cards()[0]!));
    expect(expanded()).toBe("true");

    rerender(<RunTrace steps={[started, step].map(fromActivity)} rootTaskId="root" />);
    expect(head(cards()[0]!).textContent).toContain("Running");
    expect(expanded()).toBe("true");
    expect(within(cards()[0]!).getByText("Read filing A")).toBeTruthy();
    fireEvent.click(head(cards()[0]!));
    expect(expanded()).toBe("false");
  });

  it("says how a subagent stands", () => {
    const delegate = (over: Partial<StreamActivity>) =>
      fromActivity(
        act("d1", {
          tool: "delegate.researcher",
          label: "Delegate to researcher",
          child_task_id: "one",
          ...over,
        }),
      );
    const step = fromActivity(act("a1", { ...of("one", "researcher"), status: "running" }));
    const { rerender } = render(
      <RunTrace
        steps={[delegate({ child_task_id: undefined, status: "queued", detail: "No room yet" })]}
        rootTaskId="root"
      />,
    );
    const shows = (words: string) => expect(head(cards()[0]!).textContent).toContain(words);
    shows("Queued");
    rerender(<RunTrace steps={[delegate({ status: "queued" }), step]} rootTaskId="root" />);
    shows("Queued");
    rerender(
      <RunTrace
        steps={[delegate({ status: "waiting", detail: "Approve the slot booking" }), step]}
        rootTaskId="root"
      />,
    );
    shows("Waiting for approval");
    rerender(
      <RunTrace
        steps={[delegate({ status: "waiting", detail: "Waiting for approval decision" }), step]}
        rootTaskId="root"
      />,
    );
    shows("Waiting for approval");
    rerender(<RunTrace steps={[delegate({ status: "running" }), step]} rootTaskId="root" />);
    shows("Running");
    rerender(<RunTrace steps={[delegate({ status: "done" }), step]} rootTaskId="root" />);
    shows("Done");
    rerender(
      <RunTrace
        steps={[delegate({ status: "failed", error: "Ran out of turns" }), step]}
        rootTaskId="root"
      />,
    );
    shows("Failed");
    fireEvent.click(head(cards()[0]!));
    expect(within(cards()[0]!).getByText("Ran out of turns")).toBeTruthy();
    expect(cards()[0]!.querySelector('[data-status="running"]')).toBeNull();
  });

  it("knows from the live run that a subagent ended before its last steps say so", () => {
    const steps = [
      mixed[1]!,
      act("a1", { ...of("one", "researcher"), label: "Read filing A", status: "running" }),
    ].map(fromActivity);
    const { container } = render(
      <RunTrace
        steps={steps}
        rootTaskId="root"
        subagents={[{ task_id: "one", status: "cancelled", step_count: 57 }]}
      />,
    );
    expect(head(cards()[0]!).textContent).toBe("ResearchFind the covenantsFailed· 57 steps");
    fireEvent.click(head(cards()[0]!));
    expect(container.querySelector('[data-status="running"]')).toBeNull();
  });

  it("is headed by what the lead calls the work, said once", () => {
    const title = "Build Q4 Credit Deck";
    const start = act("d1", {
      tool: "delegate.subagent",
      label: title,
      title,
      status: "running",
      child_task_id: "one",
      args_preview: "Make 8 slides",
    });
    const work = act("a1", { ...of("one", "subagent"), label: "Compute margins", title });
    const { rerender, container } = render(
      <RunTrace steps={[start, work].map(fromActivity)} rootTaskId="root" />,
    );
    expect(head(cards()[0]!).textContent).toBe(`${title}Make 8 slidesRunning· 1 step`);
    fireEvent.click(head(cards()[0]!));
    expect(within(cards()[0]!).getByText("Compute margins")).toBeTruthy();
    expect(container.textContent).not.toMatch(/subagent/i);

    rerender(
      <RunTrace steps={[{ ...start, args_preview: title }, work].map(fromActivity)} rootTaskId="root" />,
    );
    expect(container.textContent!.split(title)).toHaveLength(3);
    rerender(
      <RunTrace
        steps={[work].map(fromActivity)}
        rootTaskId="root"
        subagents={[{ task_id: "one", status: "running", title }]}
      />,
    );
    expect(head(cards()[0]!).textContent).toBe(`${title}Running· 1 step`);
    rerender(
      <RunTrace steps={[work].map((w) => ({ ...fromActivity(w), title: undefined }))} rootTaskId="root" />,
    );
    expect(head(cards()[0]!).textContent).toBe("SubtaskDone· 1 step");
  });

  it("leaves a run without subagents as it was", () => {
    const own = [act("r1"), act("r2"), act("m1", { tool: "sandbox.export", label: "Export" })].map(
      fromActivity,
    );
    const plain = own.map(({ taskId: _t, parentTaskId: _p, childTaskId: _c, ...s }) => s);
    const html = (steps: RunStep[], rootTaskId?: string) => {
      const { container, unmount } = render(<RunTrace steps={steps} rootTaskId={rootTaskId} />);
      const out = container.innerHTML.replace(/«?_?r[\w]*»?_?/g, "");
      unmount();
      return out;
    };
    expect(html(own, "root")).toBe(html(plain));
    expect(screen.queryByTestId("conclave-subagent")).toBeNull();
  });
});

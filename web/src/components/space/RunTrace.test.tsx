import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { RunStep } from "@/lib/run-steps";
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

    // Clicking manually reveals the traceback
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

    // Second attempt starts -> grouped, remains collapsed, reports and announces 1 failed
    rerender(<RunTrace steps={[failedFirst, runningRetry]} />);
    const runningGroupBtn = screen.getByRole("button", { name: /Running Python/i });
    expect(runningGroupBtn.getAttribute("aria-expanded")).toBe("false");
    expect(runningGroupBtn.textContent).toContain("1 failed");
    expect(container.querySelector(".ui-tool-group__list")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("1 failed");

    // Second attempt succeeds -> still collapsed, reports and announces 1 failed
    rerender(<RunTrace steps={[failedFirst, succeededRetry]} />);
    const doneGroupBtn = screen.getByRole("button", { name: /Ran Python/i });
    expect(doneGroupBtn.getAttribute("aria-expanded")).toBe("false");
    expect(doneGroupBtn.textContent).toContain("1 failed");
    expect(container.querySelector(".ui-tool-group__list")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Ran Python, 1 failed");

    // Expanding the group shows both steps collapsed, with the first clearly marked Failed
    fireEvent.click(doneGroupBtn);
    expect(doneGroupBtn.getAttribute("aria-expanded")).toBe("true");
    const stepButtons = screen.getAllByRole("button", { name: /Run Python analysis in sandbox/i });
    expect(stepButtons).toHaveLength(2);
    expect(stepButtons[0]!.getAttribute("aria-expanded")).toBe("false");
    expect(stepButtons[0]!.textContent).toContain("Failed");
    expect(stepButtons[1]!.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".ui-tool__sections")).toBeNull();

    // Clicking the failed step inside reveals the traceback on demand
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

    // Retry arrives -> group mounts open and preserves the opened traceback while keeping retry collapsed
    rerender(<RunTrace steps={[failedFirst, runningRetry]} />);
    const groupBtn = screen.getByRole("button", { name: /Running Python/i });
    expect(groupBtn.getAttribute("aria-expanded")).toBe("true");
    const stepButtons = screen.getAllByRole("button", { name: /Run Python analysis in sandbox/i });
    expect(stepButtons).toHaveLength(2);
    expect(stepButtons[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(stepButtons[1]!.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".ui-tool__sections")?.textContent).toContain("KeyError");

    // Closing the failed step does not unexpectedly collapse the group itself
    fireEvent.click(stepButtons[0]!);
    expect(stepButtons[0]!.getAttribute("aria-expanded")).toBe("false");
    expect(groupBtn.getAttribute("aria-expanded")).toBe("true");
  });
});

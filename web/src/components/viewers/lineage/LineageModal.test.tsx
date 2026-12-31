import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, type LineageGraph } from "@/lib/api";
import { LineageModal } from "./LineageModal";

const graph: LineageGraph = {
  compliance_view: false,
  space_id: "s1",
  epoch: 1,
  nodes: [
    { id: "sandbox:sbx_1", kind: "sandbox", title: "Sandbox", sandbox_id: "sbx_1" },
    { id: "session:pys_1", kind: "sandbox_session", title: "Python session (sub)", session_id: "pys_1" },
    { id: "task:t1", kind: "task", title: "Task", requested_by: "ana" },
    { id: "artifact:a1", kind: "artifact", title: "Deck.pptx" },
  ],
  edges: [
    { from: "task:t1", to: "session:pys_1", relation: "used_session" },
    { from: "task:t1", to: "sandbox:sbx_1", relation: "ran_in" },
  ],
};

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(api, "lineage").mockResolvedValue(graph);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows Python sessions and sandboxes in the graph and in the list", async () => {
  const { container } = render(<LineageModal taskId="t1" onClose={() => {}} />);
  await waitFor(() => expect(container.querySelectorAll(".react-flow__node")).toHaveLength(4));
  const node = (id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
  expect(node("session:pys_1").textContent).toBe("Python sessionsPython session (sub)pys_1");
  expect(node("sandbox:sbx_1").textContent).toBe("SandboxesSandboxsbx_1");
  for (const id of ["session:pys_1", "sandbox:sbx_1"])
    expect(node(id).querySelector("svg"), "an icon of its own").toBeTruthy();
  const x = (id: string) => Number(/translate\(([\d.]+)px/.exec(node(id).style.transform)![1]);
  const across = ["task:t1", "session:pys_1", "sandbox:sbx_1", "artifact:a1"].map(x);
  expect(across).toEqual([...new Set(across)].sort((a, b) => a - b));

  fireEvent.click(screen.getByRole("radio", { name: /List/ }));
  const dialog = within(screen.getByRole("dialog"));
  for (const words of ["Python sessions", "Python session (sub)", "pys_1", "Sandboxes", "sbx_1"])
    expect(dialog.getByText(words)).toBeTruthy();
});

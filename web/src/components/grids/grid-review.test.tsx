import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { api } from "@/lib/api";
import { gridsApi, type GridCellDetail, type GridDetail, type GridRow } from "@/lib/grids";
import { GridReview, type ReviewPlace } from "./GridReview";

let pdf: Record<string, any> = {};
vi.mock("../review/PdfDocument", () => ({
  PdfDocument: (props: Record<string, unknown>) => {
    pdf = props;
    return <div data-testid="pdf" />;
  },
}));

const columns = ["Revenue", "Debt"].map((t) => ({ column_id: `c_${t}`, title: t, question: `${t}?`, answer_type: "number", unit: "$m", options: [], guidance: "" }));
const grid = { grid_id: "g1", space_id: "s1", columns, can_edit: true, can_ask: true } as unknown as GridDetail;
const start = ["A.pdf", "B.pdf"].map((name, i) => ({
  row_id: `r${i}`,
  artifact_id: `art_${i}`,
  name,
  kind: "pdf",
  text_state: "ready",
  cells: Object.fromEntries(columns.map((c) => [c.column_id, { state: "answered", stated: true, text: "$3,420m", where: "p. 1" }])),
})) as unknown as GridRow[];

const detail = (rowId: string, columnId: string): GridCellDetail => {
  const answer = {
    answer_id: `${rowId}-${columnId}`,
    kind: "agent",
    stated: true,
    value: 3420,
    display: "$3,420m",
    reasons: [],
    evidence: [{ quote: "FY 2026A", page: 1 }, { quote: "Revenue $3,420", page: 2 }],
    created_at: "2026-12-24T10:00:00Z",
  };
  return {
    row: start.find((r) => r.row_id === rowId),
    file: { state: "ready", error: "", notice: "" },
    column: columns.find((c) => c.column_id === columnId),
    state: "answered",
    error: "",
    flag: "",
    flag_reason: "",
    answer,
    agent_answer: answer,
    history: [answer],
  } as unknown as GridCellDetail;
};

function Page({ onClose = () => {} }: { onClose?: () => void }) {
  const [rows, setRows] = useState(start);
  const [place, setPlace] = useState<ReviewPlace | null>(null);
  return (
    <GridReview
      grid={grid}
      me="ana"
      rows={rows}
      place={place}
      onPlace={setPlace}
      onClose={onClose}
      onRowsUpdated={(up) => setRows((all) => all.map((r) => up.find((u) => u.row_id === r.row_id) ?? r))}
      onAskAgain={async () => {}}
    />
  );
}

let change: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.restoreAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(api, "artifactBytes").mockResolvedValue({ bytes: new ArrayBuffer(1), contentType: "application/pdf" });
  const checked = new Map<string, GridRow>();
  vi.spyOn(gridsApi, "getCell").mockImplementation(async (_g, r, c) => {
    const d = detail(r, c);
    const kind = checked.get(r)?.cells[c]?.checked_by_person;
    return kind ? { ...d, answer: { ...d.answer!, kind } } : d;
  });
  change = vi.spyOn(gridsApi, "changeCell").mockImplementation(async (_g, r, c, body) => {
    const row = checked.get(r) ?? start.find((x) => x.row_id === r)!;
    const kind = body.action === "correct" ? "correction" : "confirmation";
    const next = { ...row, cells: { ...row.cells, [c]: { ...row.cells[c]!, checked_by_person: kind } } } as GridRow;
    checked.set(r, next);
    return { rows: [next] };
  });
});

const key = (k: string, init = {}) => act(async () => void fireEvent.keyDown(document.body, { key: k, ...init }));
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 400))));

it("marks the passage with the answer, and goes on to the next question and file as answers are confirmed", async () => {
  render(<Page />);
  await screen.findByText("Revenue?");
  await waitFor(() => expect(pdf.quotes).toHaveLength(2));
  expect(pdf.quotes.find((q: { active: boolean }) => q.active)).toMatchObject({ quote: "Revenue $3,420", page: 2 });

  // At once, or with the key held down, nothing is confirmed.
  await key("Enter");
  await settle();
  await key("Enter", { repeat: true });
  expect(change).not.toHaveBeenCalled();
  await key("Enter");
  expect(change.mock.calls[0]!.slice(1)).toMatchObject(["r0", "c_Revenue", { action: "confirm", answer_id: "r0-c_Revenue" }]);
  await screen.findByText("Debt?");
  await settle();
  await key("Enter");
  await screen.findByText(/Nothing left to check in this file\. Next: B\.pdf/);
  expect(screen.getByText("2 of 4 checked")).toBeTruthy();
});

it("corrects an answer with words selected in the document, and keeps where they were", async () => {
  render(<Page />);
  await screen.findByText("Revenue?");
  await waitFor(() => expect(pdf.selectionAction).toBeTruthy());
  const { getByText } = render(pdf.selectionAction({ text: "Revenue of $3,680 million", page: 3 }, () => {}));
  await act(async () => void fireEvent.click(getByText("Use as the answer")));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save correction" })));
  expect(change.mock.calls[0]![3]).toMatchObject({
    action: "correct",
    value: "3680",
    source: { quote: "Revenue of $3,680 million", page: 3 },
  });
});

it("moves with the arrow keys and closes with Escape, but not while typing", async () => {
  const close = vi.fn();
  render(<Page onClose={close} />);
  await screen.findByText("Revenue?");
  await key("ArrowDown");
  await screen.findByText("Debt?");
  await key("]");
  await waitFor(() => expect(screen.getByTitle("B.pdf")).toBeTruthy());
  await screen.findByText("Revenue?");
  await key("e");
  const box = screen.getByPlaceholderText(/Enter number/);
  fireEvent.keyDown(box, { key: "Escape" });
  expect(close).not.toHaveBeenCalled();
  expect(screen.queryByPlaceholderText(/Enter number/)).toBeNull();
  await key("Escape");
  expect(close).toHaveBeenCalledOnce();
});

it("filters and steps across flagged questions needing a look", async () => {
  const flaggedRows = [
    {
      row_id: "r0",
      artifact_id: "art_0",
      name: "A.pdf",
      kind: "pdf",
      text_state: "ready",
      cells: {
        c_Revenue: { state: "answered", stated: true, text: "$3,420m", confidence: "high", where: "p. 1" },
        c_Debt: {
          state: "answered",
          stated: true,
          text: "$910m",
          confidence: "low",
          flag: "check",
          flag_reason: "Figure not found in quote",
          where: "p. 2",
        },
      },
    },
  ] as unknown as GridRow[];

  vi.spyOn(gridsApi, "getCell").mockImplementation(async (_g, r, c) => {
    const base = detail(r, c);
    if (c === "c_Debt") {
      return {
        ...base,
        flag: "check",
        flag_reason: "Figure not found in quote",
        answer: { ...base.answer!, confidence: "low", display: "$910m", reasons: ["Figure not found in quote"] },
      };
    }
    return {
      ...base,
      answer: { ...base.answer!, confidence: "high", reasons: ["Quoted verbatim on page 2."] },
    };
  });

  function FlaggedPage() {
    const [rows, setRows] = useState(flaggedRows);
    const [place, setPlace] = useState<ReviewPlace | null>({ rowId: "r0", columnId: "c_Revenue" });
    return (
      <GridReview
        grid={grid}
        me="ana"
        rows={rows}
        place={place}
        onPlace={setPlace}
        onClose={() => {}}
        onRowsUpdated={(up) => setRows((all) => all.map((r) => up.find((u) => u.row_id === r.row_id) ?? r))}
        onAskAgain={async () => {}}
      />
    );
  }

  render(<FlaggedPage />);
  await screen.findByText("Revenue?");
  // Passing verified cell shows calibrated Verified pill and keeps check notes collapsed by default
  expect(screen.getAllByText("Verified").length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText(/Why verified/)).toBeTruthy();
  expect(screen.queryByText("Quoted verbatim on page 2.")).toBeNull();
  // Stepper shows 1 needs a look and jumps straight to the flagged Debt cell
  expect(screen.getByText("1 needs a look")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next flagged question" }));
  await screen.findByText("Debt?");
  expect(screen.getByText("Issue 1 of 1")).toBeTruthy();
  expect(screen.getAllByText("Check failed").length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByText("Figure not found in quote").length).toBeGreaterThan(0);
  // Switching to "Needs a look" filter keeps Debt and hides clean Revenue
  fireEvent.click(screen.getByRole("button", { name: /Needs a look/ }));
  expect(screen.queryByText("Revenue")).toBeNull();
  expect(screen.getByText("Debt")).toBeTruthy();

  // Confirming the only flagged item shows the empty state with a "Show all questions" reset button
  await settle();
  await key("Enter");
  await screen.findByText("Nothing needs a look in this file");
  fireEvent.click(screen.getByRole("button", { name: "Show all questions" }));
  expect(screen.getByText("Revenue")).toBeTruthy();
});

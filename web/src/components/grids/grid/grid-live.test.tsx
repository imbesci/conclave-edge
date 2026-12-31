import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, type Person } from "@/lib/api";
import { gridsApi } from "@/lib/grids/grids-api";
import { type GridCellDetail, type GridDetail, type GridRowsPage } from "@/lib/grids/grid-types";
import { FakeSocket } from "@/test/fake-socket";
import { CellInspector } from "../cell/CellInspector";
import { GridView } from "./GridView";

beforeEach(() => {
  vi.restoreAllMocks();
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => vi.unstubAllGlobals());

const column = {
  column_id: "c1",
  title: "Margin",
  question: "Margin?",
  answer_type: "text",
  unit: "",
  guidance: "",
  options: [],
};

describe("confirming an answer in a data room", () => {
  const cell = (id: string, display: string) =>
    ({
      row: { row_id: "r1", artifact_id: "a1", name: "Loan.pdf", kind: "pdf", page_count: 1 },
      file: { state: "ready", error: "", notice: "", sections: 1, pages_read: 1 },
      column,
      state: "answered",
      error: "",
      flag: "",
      flag_reason: "",
      answer: {
        answer_id: id,
        kind: "agent",
        stated: true,
        value: display,
        display,
        reasons: [],
        evidence: [],
        created_at: "2026-12-24T10:00:00Z",
      },
      agent_answer: {
        answer_id: id,
        kind: "agent",
        stated: true,
        value: display,
        display,
        reasons: [],
        evidence: [],
        created_at: "2026-12-24T10:00:00Z",
      },
      history: [],
    }) as unknown as GridCellDetail;
  const inspector = (sig = "1") => (
    <CellInspector
      gridId="g1"
      spaceId="s1"
      rowId="r1"
      columnId="c1"
      cellSignature={sig}
      canEdit
      canAsk
      onClose={() => {}}
      onRowsUpdated={() => {}}
      onAskAgain={async () => {}}
    />
  );
  const confirm = () => screen.getByRole("button", { name: "Confirm" }) as HTMLButtonElement;

  it("does not confirm an answer the person was not shown", async () => {
    const get = vi.spyOn(gridsApi, "getCell").mockResolvedValue(cell("ans_1", "12.5%"));
    const change = vi.spyOn(gridsApi, "changeCell").mockResolvedValue({ rows: [] });
    const bad = vi.spyOn(toast, "error");
    render(inspector());
    await screen.findByText("12.5%");
    get.mockResolvedValue(cell("ans_2", "15%"));
    await act(async () => void fireEvent.click(confirm()));
    expect(change).not.toHaveBeenCalled();
    expect(bad).toHaveBeenCalledWith("This answer has changed. Look at it again first.");
    await screen.findByText("15%");
    expect(confirm().disabled).toBe(true);
  });

  it("says which answer is confirmed", async () => {
    vi.spyOn(gridsApi, "getCell").mockResolvedValue(cell("ans_1", "12.5%"));
    const change = vi.spyOn(gridsApi, "changeCell").mockResolvedValue({ rows: [] });
    render(inspector());
    await screen.findByText("12.5%");
    await act(async () => void fireEvent.click(confirm()));
    expect(change.mock.calls[0]![3]).toMatchObject({
      action: "confirm",
      answer_id: "ans_1",
      agent_answer_id: "ans_1",
    });
  });

  it("shows the new answer when core refuses the old one", async () => {
    const get = vi.spyOn(gridsApi, "getCell").mockResolvedValue(cell("ans_1", "12.5%"));
    vi.spyOn(gridsApi, "changeCell").mockImplementation(async () => {
      get.mockResolvedValue(cell("ans_2", "15%"));
      throw new ApiError(409, "This answer changed.");
    });
    render(inspector());
    await screen.findByText("12.5%");
    await act(async () => void fireEvent.click(confirm()));
    await screen.findByText("15%");
  });
});

describe("live updates of a grid", () => {
  const progress = { files: 1, files_done: 1, files_failed: 0, open: 0, answered: 1, flagged: 0 };
  const page = (cursor: string): GridRowsPage => ({
    cursor,
    rows: [],
    progress,
    rows_key: "r",
    columns_key: "c",
  });
  const grid = {
    grid_id: "g1",
    space_id: "s1",
    space_name: "Deal",
    space_kind: "private",
    title: "Loans",
    columns: [column],
    progress,
    limits: { files: 1, questions: 1 },
    notice: "",
  } as unknown as GridDetail;
  const view = (signInCount: number, onAuthExpired = () => {}) => (
    <GridView
      gridId="g1"
      me={{ principal_id: "ana", display_name: "Ana" } as Person}
      spaces={[]}
      navigate={() => {}}
      signInCount={signInCount}
      onAuthExpired={onAuthExpired}
    />
  );

  it("reads once more when a change is announced during a refresh", async () => {
    vi.spyOn(gridsApi, "getGrid").mockResolvedValue(grid);
    vi.spyOn(gridsApi, "loadAllRows").mockResolvedValue(page("1"));
    const waiting: ((p: GridRowsPage) => void)[] = [];
    const rows = vi
      .spyOn(gridsApi, "getRows")
      .mockImplementation(() => new Promise((done) => waiting.push(done)));
    render(view(0));
    await waitFor(() => expect(FakeSocket.all).toHaveLength(1));
    const changed = () => act(async () => FakeSocket.last().receive({ space_event: { kind: "grid" } }));
    await changed();
    await changed();
    await changed();
    expect(rows).toHaveBeenCalledTimes(1);
    await act(async () => waiting[0]!(page("2")));
    expect(rows).toHaveBeenCalledTimes(2);
    expect(rows.mock.calls[1]![1]).toEqual({ since: "2" });
    await act(async () => waiting[1]!(page("3")));
    expect(rows).toHaveBeenCalledTimes(2);
  });

  it("asks to sign in when the session has run out, and connects again afterwards", async () => {
    vi.spyOn(gridsApi, "getGrid").mockResolvedValue(grid);
    const all = vi.spyOn(gridsApi, "loadAllRows").mockResolvedValue(page("1"));
    const me = vi.spyOn(api, "me").mockRejectedValue(new ApiError(401, "expired"));
    const expired = vi.fn();
    const { rerender } = render(view(0, expired));
    await waitFor(() => expect(FakeSocket.all).toHaveLength(1));
    await act(async () => FakeSocket.last().onclose?.({ code: 4401 }));
    expect(expired).toHaveBeenCalledOnce();
    const loads = all.mock.calls.length;
    rerender(view(1, expired));
    await waitFor(() => expect(FakeSocket.all).toHaveLength(2));
    expect(all.mock.calls.length).toBe(loads + 1);
    me.mockResolvedValue({ principal_id: "ana" } as Person);
    await act(async () => FakeSocket.last().onclose?.({ code: 4401 }));
    await waitFor(() => expect(FakeSocket.all).toHaveLength(3));
    expect(expired).toHaveBeenCalledOnce();
  });
});

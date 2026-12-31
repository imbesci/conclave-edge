import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { api, type Person } from "@/lib/api";
import * as confirm from "@/lib/interface/confirm";
import { ApiError } from "@/lib/http/request";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type TeamBoard, type Widget, type WidgetShare, type WidgetSpec } from "@/lib/widgets/widget-types";
import { BoardPage } from "../BoardPage";
import { WidgetShareInboxCard } from "../widgets/WidgetShareInboxCard";

const spec = (issuer: string): WidgetSpec => ({
  type: "data",
  block: "number",
  value: "total",
  query: {
    kind: "exposure",
    measures: [{ name: "total", op: "sum", field: "exposure" }],
    filters: [{ field: "issuer", op: "eq", value: issuer }],
  },
});
const widget = (id: string, over: Partial<Widget> = {}): Widget => ({
  widget_id: id,
  title: id,
  spec: spec(id),
  size: "s",
  refresh_minutes: 15,
  rows: [{ total: 5 }],
  fetched_at: null,
  error: null,
  due: false,
  ...over,
});
const team = { target: "group:credit", kind: "group" as const, name: "Credit" };
const board = (over: Partial<TeamBoard> = {}): TeamBoard => ({
  board_id: "tb_1",
  title: "Credit desk",
  live: true,
  is_owner: false,
  owner_name: "Ben Ortiz",
  widgets: [widget("Falcon")],
  left_out: 0,
  share_id: null,
  targets: [],
  sources: [],
  waiting: null,
  ...over,
});
const asked = {
  share_id: "wgs_1",
  board_id: "tb_1",
  kind: "board",
  title: "Credit desk",
  content_sha256: "abc",
  reason: "",
  status: "pending",
  targets: [team],
  requested_by: "ana",
  requested_by_name: "Ana Reyes",
  created_at: "2026-12-30T10:00:00Z",
} as unknown as Extract<WidgetShare, { kind: "board" }>;
const navigate = vi.fn();
const show = (boardId?: string) =>
  render(
    <BoardPage
      boardId={boardId}
      me={{ principal_id: "ana", display_name: "Ana Reyes" } as Person}
      spaces={[]}
      navigate={navigate}
      onAsk={vi.fn()}
    />,
  );

beforeEach(() => {
  vi.restoreAllMocks();
  navigate.mockReset();
  vi.spyOn(widgetsApi, "board").mockResolvedValue({
    widgets: [widget("Alpha"), widget("Beta"), widget("Inbox", { spec: { type: "inbox" } })],
    max_widgets: 40,
  });
  vi.spyOn(widgetsApi, "boards").mockResolvedValue([{ board_id: "tb_1", title: "Credit desk", live: true }]);
  vi.spyOn(widgetsApi, "shareTargets").mockResolvedValue({ targets: [team] });
  vi.spyOn(widgetsApi, "askBoard").mockResolvedValue(asked);
  vi.spyOn(widgetsApi, "sources").mockResolvedValue({
    kinds: [{ kind: "exposure", label: "Exposures" }],
    presets: [],
    fields: [],
  });
  vi.spyOn(widgetsApi, "preview").mockResolvedValue({ rows: [{ total: 5 }], error: null });
  vi.spyOn(api, "inbox").mockResolvedValue({ approvals: [], alerts: [], finished: [], mentions: [] });
});

it("asks for a board made of the widgets on Home, without the personal lists", async () => {
  show();
  fireEvent.click(await screen.findByRole("tab", { name: "Credit desk" }));
  expect(navigate).toHaveBeenCalledWith({ view: "board", boardId: "tb_1" });
  fireEvent.click(await screen.findByRole("button", { name: "Share as a board" }));
  const dialog = await screen.findByRole("dialog");
  expect((await within(dialog).findAllByRole("checkbox")).length).toBe(2);
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "Alpha" }));
  fireEvent.change(within(dialog).getByPlaceholderText(/Such as/), { target: { value: " Desk " } });
  fireEvent.click(await within(dialog).findByRole("button", { name: /Credit/ }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Ask for approval" }));
  await waitFor(() =>
    expect(widgetsApi.askBoard).toHaveBeenCalledWith(
      { title: "Desk", widget_ids: ["Beta"], targets: ["group:credit"], reason: "" },
      undefined,
    ),
  );
  await waitFor(() => expect(navigate).toHaveBeenLastCalledWith({ view: "board", boardId: "tb_1" }));
});

it("shows a team board with this person's figures, and keeps a widget on their Home", async () => {
  const first = board({ widgets: [widget("Falcon", { due: true, rows: null })], left_out: 1 });
  vi.spyOn(widgetsApi, "teamBoard").mockResolvedValue(first);
  const read = vi.spyOn(widgetsApi, "refreshTeamBoard").mockResolvedValue(board({ left_out: 1 }));
  const keep = vi.spyOn(widgetsApi, "keepFromBoard").mockResolvedValue({ widget_id: "wg_2" });
  show("tb_1");
  await waitFor(() => expect(read).toHaveBeenCalledWith("tb_1", { widget_ids: ["Falcon"], force: false }));
  await waitFor(() => expect(screen.getByTestId("widget").textContent).toContain("5"));
  expect(screen.getByText(/One widget is left out/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Stop sharing" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Options for Falcon" }));
  fireEvent.click(screen.getByText("Add to my Home"));
  await waitFor(() => expect(keep).toHaveBeenCalledWith("tb_1", "Falcon"));
});

it("lets its owner change it, keeping a widget that has left their Home, and stop it", async () => {
  const mine = board({
    is_owner: true,
    share_id: "wgs_0",
    targets: [team],
    sources: [
      { source: "Beta", title: "Beta" },
      { source: "Old", title: "Old one" },
    ],
  });
  vi.spyOn(widgetsApi, "teamBoard").mockResolvedValue(mine);
  const end = vi.spyOn(widgetsApi, "endShare").mockResolvedValue(asked);
  vi.spyOn(confirm, "confirmDialog").mockResolvedValue(true);
  show("tb_1");
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  const dialog = await screen.findByRole("dialog");
  expect(
    ((await within(dialog).findByRole("checkbox", { name: /Old one/ })) as HTMLInputElement).checked,
  ).toBe(true);
  expect((within(dialog).getByRole("checkbox", { name: "Alpha" }) as HTMLInputElement).checked).toBe(false);
  fireEvent.click(within(dialog).getByRole("button", { name: "Ask for approval" }));
  await waitFor(() =>
    expect(widgetsApi.askBoard).toHaveBeenCalledWith(
      { title: "Credit desk", widget_ids: ["Beta", "Old"], targets: ["group:credit"], reason: "" },
      "tb_1",
    ),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
  await waitFor(() => expect(end).toHaveBeenCalledWith("wgs_0"));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ view: "board" }, true));
});

it("says a board is closed, and that a new one waits", async () => {
  const get = vi
    .spyOn(widgetsApi, "teamBoard")
    .mockRejectedValue(new ApiError(404, "this board isn't shared with you, or not any more"));
  const { unmount } = show("tb_1");
  expect((await screen.findByRole("alert")).textContent).toContain("isn't shared with you");
  unmount();
  get.mockResolvedValue(board({ live: false, is_owner: true, widgets: [], targets: [team], waiting: asked }));
  show("tb_1");
  expect((await screen.findByTestId("board-waiting")).textContent).toContain("Nobody else can open it yet");
});

it("shows whoever checks a new version what is different", async () => {
  const w = (source: string, issuer = source) => ({
    source,
    title: source,
    spec: spec(issuer),
    size: "s" as const,
    refresh_minutes: 15,
  });
  const decide = vi.spyOn(widgetsApi, "decide").mockResolvedValue(asked);
  const share: WidgetShare = {
    ...asked,
    content: { widgets: [w("Same"), w("Other", "Acme"), w("Fresh")] },
    replaces: {
      title: "Desk",
      targets: [{ ...team, name: "Research" }],
      content: { widgets: [w("Same"), w("Other"), w("Gone")] },
      hidden: 1,
    },
  };
  render(<WidgetShareInboxCard share={share} onDecided={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Check board" }));
  const tag = async (name: string) =>
    within(await screen.findByRole("region", { name })).getByRole("heading").textContent;
  expect([await tag("Same"), await tag("Other"), await tag("Fresh")]).toEqual([
    "Same ",
    "Other Changed",
    "Fresh New",
  ]);
  expect(
    screen.getByText(
      "Its name was “Desk”. Until now it was for Research. Taken off: Gone. It also had a widget that you may not see.",
    ),
  ).toBeTruthy();
  expect(screen.getByText("Issuer is Acme")).toBeTruthy();
  expect(widgetsApi.preview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() =>
    expect(decide).toHaveBeenCalledWith("wgs_1", { allow: true, reviewed_sha256: "abc", reason: "" }),
  );
});

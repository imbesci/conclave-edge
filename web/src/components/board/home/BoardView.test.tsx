import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { api, type Person, type Space } from "@/lib/api";
import * as confirm from "@/lib/interface/confirm";
import { notificationsApi } from "@/lib/notifications/notifications-api";
import { type NotificationItem } from "@/lib/notifications/notification-types";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type Board, type Widget } from "@/lib/widgets/widget-types";
import { BoardView } from "./BoardView";

const widget = (id: string, over: Partial<Widget> = {}): Widget => ({
  widget_id: id,
  title: id,
  size: "s",
  refresh_minutes: 15,
  rows: [{ total: 1500 }],
  fetched_at: new Date().toISOString(),
  error: null,
  due: false,
  spec: {
    type: "data",
    block: "number",
    value: "total",
    query: { kind: "exposure", measures: [{ name: "total", op: "sum", field: "exposure" }] },
  },
  ...over,
});
const me = { principal_id: "ana", display_name: "Ana Reyes" } as Person;
let board: Board;

beforeEach(() => {
  vi.restoreAllMocks();
  board = { widgets: [widget("Exposure"), widget("Limits"), widget("P&L")], max_widgets: 40 };
  vi.spyOn(widgetsApi, "board").mockImplementation(async () => board);
  vi.spyOn(widgetsApi, "refresh").mockImplementation(async () => board);
  vi.spyOn(api, "inbox").mockResolvedValue({ approvals: [], alerts: [], finished: [], mentions: [] });
  vi.spyOn(notificationsApi, "list").mockResolvedValue({ items: [], next: null });
  vi.spyOn(notificationsApi, "mark").mockResolvedValue({ changed: 1 });
});
const show = (over: Partial<Parameters<typeof BoardView>[0]> = {}) =>
  render(
    <BoardView me={me} spaces={[]} navigate={vi.fn()} onAsk={vi.fn().mockResolvedValue(true)} {...over} />,
  );
const titles = () => screen.getAllByTestId("widget").map((w) => within(w).getByRole("heading").textContent);
const choose = (title: string, item: string) => {
  fireEvent.click(screen.getByRole("button", { name: `Options for ${title}` }));
  fireEvent.click(within(screen.getByRole("region", { name: title })).getByText(item));
};

it("reads only the widgets that are due", async () => {
  board.widgets[1] = widget("Limits", { due: true, rows: null, fetched_at: null });
  show();
  await waitFor(() =>
    expect(widgetsApi.refresh).toHaveBeenCalledWith({ widget_ids: ["Limits"], force: false }),
  );
  expect(widgetsApi.refresh).toHaveBeenCalledTimes(1);
});

it("keeps the last figures of a widget that couldn't be read, and says how old they are", async () => {
  board.widgets = [
    widget("Exposure", {
      error: "The source didn't answer in time.",
      fetched_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    }),
  ];
  show();
  const card = await screen.findByTestId("widget");
  expect(card.textContent).toContain("1,500");
  expect(card.textContent).toContain("Last updated 3 h ago. The source didn't answer in time.");
});

it("moves, resizes and removes a widget", async () => {
  const order = vi.spyOn(widgetsApi, "order").mockImplementation(async (ids) => {
    board = { ...board, widgets: ids.map((id) => board.widgets.find((w) => w.widget_id === id)!) };
    return { ok: true };
  });
  const change = vi.spyOn(widgetsApi, "change").mockResolvedValue({ widget_id: "Limits" });
  const remove = vi.spyOn(widgetsApi, "remove").mockResolvedValue({ ok: true });
  const ask = vi.spyOn(confirm, "confirmDialog").mockResolvedValue(false);
  show();
  await screen.findAllByTestId("widget");
  choose("Limits", "Move earlier");
  await waitFor(() => expect(titles()).toEqual(["Limits", "Exposure", "P&L"]));
  expect(order).toHaveBeenCalledWith(["Limits", "Exposure", "P&L"]);
  choose("Limits", "Make wide");
  expect(change).toHaveBeenCalledWith("Limits", { size: "l" });
  await act(async () => choose("Limits", "Remove"));
  expect(remove).not.toHaveBeenCalled();
  ask.mockResolvedValue(true);
  await act(async () => choose("Limits", "Remove"));
  expect(remove).toHaveBeenCalledWith("Limits");
});

it("puts a change back when it can't be saved", async () => {
  vi.spyOn(widgetsApi, "order").mockRejectedValue(new Error("offline"));
  show();
  await screen.findAllByTestId("widget");
  choose("P&L", "Move earlier");
  await waitFor(() => expect(titles()).toEqual(["Exposure", "Limits", "P&L"]));
});

it("asks in a new chat, once", async () => {
  const onAsk = vi.fn().mockResolvedValue(true);
  show({ onAsk });
  const box = screen.getByLabelText("Ask anything to start a new chat");
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.change(box, { target: { value: "  What moved?  " } });
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(onAsk).toHaveBeenCalledWith("What moved?"));
  expect(onAsk).toHaveBeenCalledTimes(1);
});

it("lists what waits and the chats that were busy last", async () => {
  board.widgets = [
    widget("For you", { spec: { type: "inbox" }, rows: null }),
    widget("Recent chats", { spec: { type: "recent" }, rows: null }),
  ];
  vi.spyOn(api, "inbox").mockResolvedValue({
    approvals: [{ approval_id: "ap1", tool: "actions.send_email", space_name: "Falcon" }],
    alerts: [],
    finished: [],
    mentions: [],
  } as never);
  const navigate = vi.fn();
  const chat = (name: string, at: string) =>
    ({ space_id: name, name, kind: "personal", member: true, last_activity_at: at }) as Space;
  show({ navigate, spaces: [chat("Older", "2026-01-01T00:00:00Z"), chat("Newer", "2026-02-01T00:00:00Z")] });
  fireEvent.click(await screen.findByText("Approve send email"));
  expect(navigate).toHaveBeenCalledWith({ view: "inbox", approvalId: "ap1" });
  const listed = screen
    .getAllByRole("button")
    .map((b) => b.textContent)
    .filter((t) => /^(Older|Newer)/.test(t ?? ""));
  expect(listed[0]).toMatch(/^Newer/);
});

const note = (id: string, title: string, over: Partial<NotificationItem> = {}) =>
  ({
    notification_id: id,
    title,
    link: `/spaces/s/messages/${id}`,
    category: "finished",
    severity: "info",
    space_name: "Falcon",
    ...over,
  }) as NotificationItem;

it("lists the unread notifications the inbox number counts, each thing once and alerts first", async () => {
  board.widgets = [widget("For you", { spec: { type: "inbox" }, rows: null })];
  vi.spyOn(api, "inbox").mockResolvedValue({
    approvals: [{ approval_id: "ap1", tool: "actions.send_email", space_name: "Falcon" }],
    alerts: [],
    finished: [],
    mentions: [],
  } as never);
  vi.spyOn(notificationsApi, "list").mockResolvedValue({
    items: [
      note("n1", "Your answer is ready in Falcon"),
      note("n2", "Approve an email", { link: "/inbox?approval=ap1", category: "approvals" }),
      note("n3", "Monitor alert: Leverage", {
        severity: "alert",
        category: "alerts",
        link: "/monitors/mon_1",
      }),
    ],
    next: null,
  });
  const navigate = vi.fn();
  const onNotificationsRead = vi.fn();
  show({ navigate, onNotificationsRead });
  await screen.findByText("Monitor alert: Leverage");
  const card = screen.getByRole("region", { name: "For you" });
  const rows = [...card.querySelectorAll(".widget-list button")].map((b) => b.textContent);
  expect(rows).toEqual([
    "Approve send emailFalcon",
    "Monitor alert: LeverageFalcon",
    "Your answer is ready in Falcon",
  ]);
  fireEvent.click(screen.getByText("Your answer is ready in Falcon"));
  expect(navigate).toHaveBeenCalledWith(
    expect.objectContaining({ view: "space", spaceId: "s", messageId: "n1" }),
  );
  expect(notificationsApi.mark).toHaveBeenCalledWith({ ids: ["n1"], action: "read" });
  await waitFor(() => expect(onNotificationsRead).toHaveBeenCalled());
});

it("says when there is nothing, but not when it couldn't be loaded", async () => {
  board.widgets = [widget("For you", { spec: { type: "inbox" }, rows: null })];
  const { unmount } = show();
  await screen.findByText("You're all caught up.");
  unmount();
  vi.spyOn(notificationsApi, "list").mockRejectedValue(new Error("down"));
  show();
  await screen.findByText(/Couldn't load your inbox/);
});

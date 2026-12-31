import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { api, type Person } from "@/lib/api";
import * as confirm from "@/lib/interface/confirm";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type Widget, type WidgetShare, type WidgetSpec } from "@/lib/widgets/widget-types";
import { BoardView } from "../home/BoardView";
import { WidgetShareInboxCard } from "./WidgetShareInboxCard";

const spec: WidgetSpec = {
  type: "data",
  block: "number",
  value: "total_exposure",
  labels: { total_exposure: "Exposure" },
  query: {
    kind: "exposure",
    measures: [{ name: "total_exposure", op: "sum", field: "exposure" }],
    filters: [{ field: "sector", op: "eq", value: "Energy" }],
  },
};
const draft = { title: "Energy", spec, size: "s" as const, refresh_minutes: 15 };
const mine: Widget = {
  ...draft,
  widget_id: "wg_1",
  rows: [{ total_exposure: 5 }],
  fetched_at: null,
  error: null,
  due: false,
};
const base = {
  widget_id: "wg_9",
  content_sha256: "abc",
  reason: "",
  requested_by: "ben",
  requested_by_name: "Ben Ortiz",
  decision_reason: "",
  decided_by: null,
  decided_by_name: "",
  decided_at: null,
  created_at: "2026-12-30T10:00:00Z",
  targets: [{ target: "user:ana", kind: "user" as const, name: "Ana Reyes" }],
};
const whole: WidgetShare = {
  ...base,
  share_id: "wgs_1",
  kind: "connected",
  title: "Energy",
  status: "approved",
  content: draft,
};
const look: WidgetShare = {
  ...base,
  share_id: "wgs_2",
  kind: "layout",
  title: "Donut chart",
  status: "approved",
  content: {
    block: "donut",
    size: "m",
    refresh_minutes: 60,
    figures: 1,
    groups: 1,
    limit: 5,
    series_by: null,
    last_days: null,
    compare_days: null,
  },
};
const navigate = vi.fn();
const show = (shareId?: string) =>
  render(
    <BoardView
      me={{ principal_id: "ana", display_name: "Ana Reyes" } as Person}
      spaces={[]}
      navigate={navigate}
      onAsk={vi.fn()}
      shareId={shareId}
    />,
  );

beforeEach(() => {
  vi.restoreAllMocks();
  navigate.mockReset();
  vi.spyOn(widgetsApi, "board").mockResolvedValue({ widgets: [mine], max_widgets: 40 });
  vi.spyOn(widgetsApi, "preview").mockResolvedValue({ rows: [{ total_exposure: 5 }], error: null });
  vi.spyOn(widgetsApi, "sharedWithMe").mockImplementation(async (id) =>
    [whole, look].filter((s) => !id || s.share_id === id),
  );
  vi.spyOn(widgetsApi, "shareTargets").mockResolvedValue({
    targets: [{ target: "firm", kind: "firm", name: "Everyone" }],
  });
  vi.spyOn(widgetsApi, "add").mockResolvedValue({ widget_id: "wg_2" });
  vi.spyOn(widgetsApi, "addShared").mockResolvedValue({ widget_id: "wg_3" });
  vi.spyOn(widgetsApi, "change").mockResolvedValue({ widget_id: "wg_3" });
  vi.spyOn(api, "people").mockResolvedValue([]);
  vi.spyOn(widgetsApi, "sources").mockResolvedValue({
    kinds: [{ kind: "exposure", label: "Exposures" }],
    presets: [],
    fields: [
      { field: "exposure", label: "Exposure", type: "number", kinds: ["exposure"] },
      { field: "sector", label: "Sector", type: "text", kinds: ["exposure"] },
    ],
  });
});

it("shares the look at once and asks for approval of the whole widget", async () => {
  const shares = vi.spyOn(widgetsApi, "shares").mockResolvedValue([]);
  const share = vi.spyOn(widgetsApi, "share").mockResolvedValue(whole);
  const end = vi.spyOn(widgetsApi, "endShare").mockResolvedValue(whole);
  vi.spyOn(confirm, "confirmDialog").mockResolvedValue(true);
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Options for Energy" }));
  fireEvent.click(within(screen.getByTestId("widget")).getByText("Share"));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(await within(dialog).findByText("Everyone"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Share the look" }));
  await waitFor(() =>
    expect(share).toHaveBeenCalledWith("wg_1", { kind: "layout", targets: ["firm"], reason: "" }),
  );

  shares.mockResolvedValue([{ ...whole, status: "pending" }]);
  fireEvent.click(within(dialog).getByRole("radio", { name: /The whole widget/ }));
  fireEvent.click(await within(dialog).findByText("Everyone"));
  fireEvent.change(within(dialog).getByLabelText("Why they need it"), { target: { value: "Weekly call" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Ask for approval" }));
  await waitFor(() =>
    expect(share).toHaveBeenLastCalledWith("wg_1", {
      kind: "connected",
      targets: ["firm"],
      reason: "Weekly call",
    }),
  );
  fireEvent.click(await within(dialog).findByRole("button", { name: "Withdraw" }));
  expect(within(dialog).queryByLabelText("Find people or teams")).toBeNull();
  await waitFor(() => expect(end).toHaveBeenCalledWith("wgs_1"));
});

it("adds a shared widget from its link, as it is or changed", async () => {
  const { unmount } = show("wgs_1");
  await screen.findByText(/Shared by Ben Ortiz/);
  fireEvent.click(screen.getByRole("button", { name: "Add to Home" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ view: "board" }, true));
  expect(widgetsApi.addShared).toHaveBeenCalledWith("wgs_1");
  expect(widgetsApi.change).not.toHaveBeenCalled();
  unmount();

  show("wgs_1");
  fireEvent.change(await screen.findByPlaceholderText(/Such as/), { target: { value: "My energy" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to Home" }));
  await waitFor(() =>
    expect(widgetsApi.change).toHaveBeenCalledWith("wg_3", {
      title: "My energy",
      size: "s",
      refresh_minutes: 15,
    }),
  );
  expect(widgetsApi.add).not.toHaveBeenCalled();
});

it("fills the editor with a shared look, and says when a share is over", async () => {
  const { unmount } = show();
  fireEvent.click(await screen.findByRole("button", { name: "Add widget" }));
  fireEvent.click(await screen.findByRole("button", { name: /Donut chart/ }));
  await screen.findByText(/Ben Ortiz shared how this looks/);
  fireEvent.change(screen.getByPlaceholderText(/Such as/), { target: { value: "Mine" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to Home" }));
  await waitFor(() =>
    expect(widgetsApi.add).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Mine", size: "m", refresh_minutes: 60 }),
    ),
  );
  expect(widgetsApi.addShared).not.toHaveBeenCalled();
  unmount();
  show("wgs_gone");
  expect((await screen.findByRole("alert")).textContent).toContain("isn't shared with you");
});

it("shows what a widget reads before it is approved", async () => {
  const decide = vi.spyOn(widgetsApi, "decide").mockResolvedValue(whole);
  const onDecided = vi.fn();
  render(<WidgetShareInboxCard share={{ ...whole, status: "pending" }} onDecided={onDecided} />);
  fireEvent.click(screen.getByRole("button", { name: "Check widget" }));
  await screen.findByText("Sector is Energy");
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(onDecided).toHaveBeenCalled());
  expect(decide).toHaveBeenCalledWith("wgs_1", { allow: true, reviewed_sha256: "abc", reason: "" });
});

it("adds a changed widget whole or not at all, so that trying again doesn't add it twice", async () => {
  const remove = vi.spyOn(widgetsApi, "remove").mockResolvedValue({ ok: true });
  vi.spyOn(widgetsApi, "change").mockRejectedValueOnce(new Error("that can't be asked"));
  show("wgs_1");
  fireEvent.change(await screen.findByPlaceholderText(/Such as/), { target: { value: "My energy" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to Home" }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith("wg_3"));
  expect(navigate).not.toHaveBeenCalled();
  await waitFor(() =>
    expect((screen.getByRole("button", { name: "Add to Home" }) as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Add to Home" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ view: "board" }, true));
  expect(remove).toHaveBeenCalledTimes(1);
});

it("looks a link up by itself when the list of the latest doesn't have it", async () => {
  vi.spyOn(widgetsApi, "sharedWithMe").mockImplementation(async (id) => (id === "wgs_1" ? [whole] : [look]));
  show("wgs_1");
  await screen.findByText(/Shared by Ben Ortiz/);
});

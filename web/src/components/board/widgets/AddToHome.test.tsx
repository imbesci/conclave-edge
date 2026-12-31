import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { Message } from "@/lib/api";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type OriginDraft, type WidgetSpec } from "@/lib/widgets/widget-types";
import { MessageWidgetAction } from "./AddToHome";

const spec: WidgetSpec = {
  type: "data",
  block: "number",
  value: "total_exposure",
  query: { kind: "exposure", measures: [{ name: "total_exposure", op: "sum", field: "exposure" }] },
};
const offer = (title: string, notes: string[] = []): OriginDraft => ({
  object_ref: title,
  about: `About ${title}.`,
  title,
  spec,
  size: "s",
  refresh_minutes: 15,
  notes,
});
const answer = (widget: boolean) =>
  ({
    message_id: "m1",
    body: { sources: [{ server: "store1", object_ref: "q", ...(widget ? { widget } : {}) }] },
  }) as unknown as Message;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(widgetsApi, "sources").mockResolvedValue({
    kinds: [{ kind: "exposure", label: "Exposures" }],
    presets: [{ key: "p", title: "Ready-made", description: "", size: "s", spec }],
    fields: [
      { field: "exposure", label: "Exposure", type: "number", kinds: ["exposure"] },
      { field: "sector", label: "Sector", type: "text", kinds: ["exposure"] },
    ],
  });
  vi.spyOn(widgetsApi, "preview").mockResolvedValue({ rows: [{ total_exposure: 5 }], error: null });
  vi.spyOn(widgetsApi, "add").mockResolvedValue({ widget_id: "wg_1" });
});

it("is only on answers with figures that can be asked again", () => {
  render(<MessageWidgetAction message={answer(false)} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("opens the editor filled in, says what differs, and saves", async () => {
  const drafts = vi
    .spyOn(widgetsApi, "drafts")
    .mockResolvedValue({ drafts: [offer("Exposure", ["This shows the latest figures."])] });
  render(<MessageWidgetAction message={answer(true)} />);
  fireEvent.click(screen.getByText("Add to Home"));
  const name = await screen.findByLabelText("Name");
  expect(drafts).toHaveBeenCalledWith({ message_id: "m1" });
  expect((name as HTMLInputElement).value).toBe("Exposure");
  expect(screen.getByText("This shows the latest figures.")).toBeTruthy();
  expect(screen.queryByText("Back")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add to Home" }));
  await waitFor(() =>
    expect(widgetsApi.add).toHaveBeenCalledWith({ title: "Exposure", spec, size: "s", refresh_minutes: 15 }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("asks which one when the answer used several, and says why one can't be used", async () => {
  vi.spyOn(widgetsApi, "drafts").mockResolvedValue({
    drafts: [
      offer("Exposure"),
      offer("Limits"),
      { object_ref: "x", about: "Three ways.", problem: "Too many splits." },
    ],
  });
  render(<MessageWidgetAction message={answer(true)} />);
  fireEvent.click(screen.getByText("Add to Home"));
  expect((await screen.findByText("Too many splits.")).closest("button")!.disabled).toBe(true);
  expect(screen.queryByText("Ready-made")).toBeNull();
  fireEvent.click(screen.getByText("Limits"));
  expect(((await screen.findByLabelText("Name")) as HTMLInputElement).value).toBe("Limits");
  fireEvent.click(screen.getByText("Back"));
  await screen.findByText("Exposure");
});

it("says so when the reader can't open the figures", async () => {
  vi.spyOn(widgetsApi, "drafts").mockResolvedValue({ drafts: [] });
  render(<MessageWidgetAction message={answer(true)} />);
  fireEvent.click(screen.getByText("Add to Home"));
  expect((await screen.findByRole("alert")).textContent).toContain("can't open the figures");
});

it("goes straight to the only one that can be used", async () => {
  vi.spyOn(widgetsApi, "drafts").mockResolvedValue({
    drafts: [{ object_ref: "x", about: "Four ways.", problem: "Too many splits." }, offer("Exposure")],
  });
  render(<MessageWidgetAction message={answer(true)} />);
  fireEvent.click(screen.getByText("Add to Home"));
  expect(((await screen.findByLabelText("Name")) as HTMLInputElement).value).toBe("Exposure");
  fireEvent.click(screen.getByText("Back"));
  await screen.findByText("Too many splits.");
});

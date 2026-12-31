import { render, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";
import { pagesApi } from "@/lib/pages/pages-api";
import { usePageStore } from "./usePageStore";

function Host({ shareId, on, onRefused }: { shareId?: string; on?: boolean; onRefused?: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  usePageStore(frame, "pg_1", shareId, on, onRefused);
  return <iframe ref={frame} title="page" />;
}
const items = { rev: 3, me: { id: "ana", name: "Ana" }, items: [] };

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(pagesApi, "items").mockResolvedValue(items);
  vi.spyOn(pagesApi, "saveItem").mockResolvedValue({ ok: true });
});
const open = (shareId?: string, on?: boolean, onRefused?: () => void) => {
  const { container } = render(<Host shareId={shareId} on={on} onRefused={onRefused} />);
  const page = container.querySelector("iframe")!.contentWindow!;
  const reply = vi.spyOn(page, "postMessage").mockImplementation(() => {});
  const send = (data: unknown, source: Window = page) =>
    window.dispatchEvent(new MessageEvent("message", { data, source }));
  return { reply, send };
};

it("answers the page in the frame, for that page only", async () => {
  const { reply, send } = open();
  send({ conclave: 1, op: "list", since: 2 });
  await waitFor(() => expect(reply).toHaveBeenCalledWith({ conclave: 1, ok: items }, "*"));
  expect(pagesApi.items).toHaveBeenCalledWith("pg_1", { since: 2, share_id: undefined });
  send({ conclave: 2, op: "save", key: "a", value: 0, page_id: "pg_other", actor: "ben" });
  await waitFor(() => expect(reply).toHaveBeenCalledWith({ conclave: 2, ok: { ok: true } }, "*"));
  expect(pagesApi.saveItem).toHaveBeenCalledWith("pg_1", { key: "a", value: 0, mine: false });
  send({ conclave: 3, op: "delete-everything" });
  await waitFor(() => expect(reply).toHaveBeenCalledWith({ conclave: 3, error: "Unknown request" }, "*"));
});

it("listens to nobody else, and saves nothing while a page is checked", async () => {
  const { reply, send } = open("pgs_1");
  send({ conclave: 1, op: "save", key: "a", value: 1 }, window);
  send({ conclave: 2, op: "save", key: "a", value: 1 });
  await waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
  expect(reply.mock.calls[0]![0]).toMatchObject({
    conclave: 2,
    error: expect.stringContaining("only checking"),
  });
  expect(pagesApi.saveItem).not.toHaveBeenCalled();
});

it("stops a page that keeps saving", async () => {
  const { reply, send } = open();
  for (let i = 0; i < 125; i++) send({ conclave: i, op: "save", key: "a", value: i });
  await waitFor(() => expect(reply).toHaveBeenCalledTimes(125));
  expect(pagesApi.saveItem).toHaveBeenCalledTimes(120);
});

it("asks the server for nothing while saving on pages is turned off", async () => {
  const { reply, send } = open(undefined, false);
  send({ conclave: 1, op: "list" });
  send({ conclave: 2, op: "save", key: "a", value: 1 });
  await waitFor(() => expect(reply).toHaveBeenCalledTimes(2));
  expect(reply.mock.calls[1]![0]).toEqual({ conclave: 2, error: "Saving on pages is turned off." });
  expect(pagesApi.items).not.toHaveBeenCalled();
  expect(pagesApi.saveItem).not.toHaveBeenCalled();
});

it("stops a page that keeps asking, and says when this person may no longer read it", async () => {
  const refused = vi.fn();
  const { reply, send } = open(undefined, true, refused);
  for (let i = 0; i < 310; i++) send({ conclave: i, op: "list" });
  await waitFor(() => expect(reply).toHaveBeenCalledTimes(310));
  expect(pagesApi.items).toHaveBeenCalledTimes(300);
  expect(refused).not.toHaveBeenCalled();

  const later = open(undefined, true, refused);
  vi.spyOn(pagesApi, "items").mockRejectedValue(new ApiError(404, "page not found"));
  later.send({ conclave: 1, op: "list" });
  await waitFor(() => expect(refused).toHaveBeenCalledTimes(1));
});

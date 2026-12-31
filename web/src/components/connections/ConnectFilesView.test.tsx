import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { SIGN_IN_WINDOW, sourcesApi } from "@/lib/files/file-sources";
import { ConnectFilesView } from "./ConnectFilesView";

const posted = vi.fn();
class Channel {
  close() {}
  postMessage(what: string) {
    posted(what);
  }
}
beforeEach(() => {
  vi.restoreAllMocks();
  posted.mockClear();
  vi.stubGlobal("BroadcastChannel", Channel);
  window.name = "";
});
const settle = () => act(async () => void (await Promise.resolve()));

it("finishes in the small window, tells the picker and closes", async () => {
  window.name = SIGN_IN_WINDOW;
  vi.spyOn(sourcesApi, "finish").mockResolvedValue({ source_id: "m", name: "SharePoint" });
  const close = vi.spyOn(window, "close").mockImplementation(() => {});
  render(<ConnectFilesView code="c" state="s" navigate={() => {}} />);
  await settle();
  expect(posted).toHaveBeenCalledWith("m");
  expect(close).toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
});

it("leads back into the app when the small window was blocked", async () => {
  vi.spyOn(sourcesApi, "finish").mockRejectedValue(new Error("The sign-in ran out."));
  const navigate = vi.fn();
  render(<ConnectFilesView code="c" state="s" navigate={navigate} />);
  await settle();
  expect(screen.getByRole("alert").textContent).toContain("The sign-in ran out.");
  fireEvent.click(screen.getByRole("button", { name: "Back to Conclave" }));
  expect(navigate).toHaveBeenCalledWith({ view: "root" });
});

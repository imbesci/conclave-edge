import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { sourcesApi, type SourceItem } from "@/lib/files/file-sources";
import { FileSourcePicker } from "./FileSourcePicker";

class Channel {
  close() {}
  postMessage() {}
}
beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubGlobal("BroadcastChannel", Channel);
});

const file = (name: string, problem = ""): SourceItem => ({
  at: name,
  name,
  folder: false,
  size: 10,
  changed: null,
  where: "",
  problem,
});
const show = (more: Partial<Parameters<typeof FileSourcePicker>[0]> = {}) => {
  const props = {
    spaceId: "sp",
    sources: [{ source_id: "s1", kind: "folder" as const, name: "Archive", connected: true, account: "" }],
    onSourcesChanged: vi.fn(async () => {}),
    onBrought: vi.fn(),
    onClose: vi.fn(),
    ...more,
  };
  render(<FileSourcePicker {...props} />);
  return props;
};
const wait = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

it("brings in what was picked, and keeps what failed so it can be tried again", async () => {
  vi.spyOn(sourcesApi, "items").mockResolvedValue({
    items: [file("a.pdf"), file("b.pdf"), file("c.heic", "Can't be read")],
    more: null,
  });
  const bring = vi.spyOn(sourcesApi, "bringIn").mockImplementation(async (_s, _i, at) => {
    if (at === "b.pdf") throw new Error("It is locked");
    return { artifact_id: "art_a", name: at };
  });
  const props = show();
  await wait();
  expect((screen.getByRole("checkbox", { name: /c\.heic/ }) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Pick all 2" }));
  fireEvent.click(screen.getByRole("button", { name: "Add 2 files" }));
  await wait();
  expect(props.onBrought).toHaveBeenCalledWith([{ artifact_id: "art_a", name: "a.pdf" }]);
  expect(props.onClose).not.toHaveBeenCalled();
  expect(screen.getByText("It is locked")).toBeTruthy();
  bring.mockResolvedValue({ artifact_id: "art_b", name: "b.pdf" });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await wait();
  expect(bring).toHaveBeenCalledTimes(3);
  expect(props.onClose).toHaveBeenCalled();
});

it("asks people to sign in before it lists anything", async () => {
  const items = vi.spyOn(sourcesApi, "items");
  show({
    sources: [{ source_id: "m", kind: "microsoft", name: "SharePoint", connected: false, account: "" }],
  });
  await wait();
  expect(items).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Sign in with Microsoft" })).toBeTruthy();
});

it("gives the focus back to the button that opened it", async () => {
  vi.spyOn(sourcesApi, "items").mockResolvedValue({ items: [file("a.pdf")], more: null });
  const opener = document.body.appendChild(document.createElement("button"));
  opener.focus();
  const { unmount } = render(
    <FileSourcePicker
      spaceId="sp"
      sources={[{ source_id: "s1", kind: "folder", name: "Archive", connected: true, account: "" }]}
      onSourcesChanged={async () => {}}
      onBrought={() => {}}
      onClose={() => {}}
    />,
  );
  await wait();
  expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
  unmount();
  expect(document.activeElement).toBe(opener);
  opener.remove();
});

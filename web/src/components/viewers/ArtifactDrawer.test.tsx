import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, type ArtifactDetail } from "@/lib/api";
import { reviewApi } from "@/lib/review";
import { ArtifactDrawer } from "./ArtifactDrawer";

const BASE_DETAIL: ArtifactDetail = {
  artifact: {
    artifact_id: "art_1",
    space_id: "sp_1",
    name: "memo.md",
    title: "Credit Memo",
    kind: "markdown",
    render_mode: "markdown",
    version: 1,
    inline_content: "# Memo\n\nLeverage is 4.5x.",
  },
  versions: [
    {
      artifact_id: "art_1",
      version: 1,
      created_at: "2026-01-10T10:00:00Z",
    },
  ],
  chunks: [],
  comments: [],
};

describe("ArtifactDrawer live refresh loop (A55)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches comments and reviews once per liveRefreshTick instead of looping endlessly", async () => {
    let detailCalls = 0;
    let commentCalls = 0;
    let reviewCalls = 0;

    vi.spyOn(api, "artifactDetail").mockImplementation(async () => {
      detailCalls += 1;
      return { ...BASE_DETAIL, comments: [...BASE_DETAIL.comments] };
    });
    vi.spyOn(reviewApi, "listComments").mockImplementation(async () => {
      commentCalls += 1;
      if (commentCalls > 15) {
        // Stop runaway test loop by throwing after demonstrating the loop
        throw new Error("loop cap");
      }
      return [
        {
          comment_id: "cmt_1",
          artifact_id: "art_1",
          author: "bob",
          author_name: "Bob",
          body: "Check leverage",
          status: "open",
          anchor: { kind: "text", quote: "4.5x" },
          created_at: "2026-01-10T10:05:00Z",
        },
      ];
    });
    vi.spyOn(reviewApi, "listReviews").mockImplementation(async () => {
      reviewCalls += 1;
      if (reviewCalls > 15) throw new Error("loop cap");
      return [];
    });

    const props = {
      spaceId: "sp_1",
      me: "alice",
      artifactId: "art_1",
      people: [{ principal_id: "alice", display_name: "Alice" }],
      onClose: vi.fn(),
      onSelectArtifact: vi.fn(),
    };

    const { rerender } = render(<ArtifactDrawer {...props} liveRefreshTick={0} />);

    await waitFor(() => expect(detailCalls).toBe(1));
    await waitFor(() => expect(reviewCalls).toBe(1));
    expect(commentCalls).toBe(0);

    // First live WebSocket event arrives
    rerender(<ArtifactDrawer {...props} liveRefreshTick={1} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });

    // Parent re-renders with the same liveRefreshTick (e.g. App unread update)
    rerender(<ArtifactDrawer {...props} liveRefreshTick={1} />);
    rerender(<ArtifactDrawer {...props} liveRefreshTick={1} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(commentCalls).toBe(1);
    expect(reviewCalls).toBe(2); // 1 initial + 1 live refresh
    expect(detailCalls).toBe(1);

    // Second live WebSocket event arrives
    rerender(<ArtifactDrawer {...props} liveRefreshTick={2} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(commentCalls).toBe(2);
    expect(reviewCalls).toBe(3);
  });

  it("does not loop when a live review finishes with status done and refreshes detail", async () => {
    let detailCalls = 0;
    let commentCalls = 0;
    let reviewCalls = 0;

    vi.spyOn(api, "artifactDetail").mockImplementation(async () => {
      detailCalls += 1;
      if (detailCalls > 15) throw new Error("loop cap");
      return { ...BASE_DETAIL, comments: [] };
    });
    vi.spyOn(reviewApi, "listComments").mockImplementation(async () => {
      commentCalls += 1;
      return [];
    });
    vi.spyOn(reviewApi, "listReviews").mockImplementation(async () => {
      reviewCalls += 1;
      if (reviewCalls === 1) return [];
      return [
        {
          review_id: "rev_1",
          space_id: "sp_1",
          series_id: "ser_1",
          artifact_id: "art_1",
          requested_by: "alice",
          role: "lead",
          instruction: "",
          comment_ids: [],
          status: "done",
          changes: [],
          not_done: [],
          new_artifact_id: "art_2",
          new_version: 2,
          error: null,
          created_at: "2026-01-10T10:00:00Z",
          updated_at: "2026-01-10T10:01:00Z",
        },
      ];
    });

    const props = {
      spaceId: "sp_1",
      me: "alice",
      artifactId: "art_1",
      people: [{ principal_id: "alice", display_name: "Alice" }],
      onClose: vi.fn(),
      onSelectArtifact: vi.fn(),
    };

    const { rerender } = render(<ArtifactDrawer {...props} liveRefreshTick={0} />);
    await waitFor(() => expect(detailCalls).toBe(1));

    rerender(<ArtifactDrawer {...props} liveRefreshTick={1} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });

    expect(commentCalls).toBe(1);
    expect(reviewCalls).toBe(2);
    expect(detailCalls).toBe(2);

    // Later events find the same finished review: the file itself is not loaded again.
    rerender(<ArtifactDrawer {...props} liveRefreshTick={2} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });
    expect(reviewCalls).toBe(3);
    expect(detailCalls).toBe(2);
  });
});

describe("ArtifactDrawer expanded workspace view", () => {
  it("expands inside the workspace without entering browser fullscreen, and Escape collapses before closing", async () => {
    vi.restoreAllMocks();
    vi.spyOn(api, "artifactDetail").mockResolvedValue(BASE_DETAIL);
    vi.spyOn(reviewApi, "listComments").mockResolvedValue([]);
    const requestFullscreen = vi.fn();
    Object.defineProperty(document.documentElement, "requestFullscreen", {
      configurable: true,
      value: requestFullscreen,
    });
    const onClose = vi.fn();
    render(<ArtifactDrawer spaceId="sp_1" artifactId="art_1" me="ana" onClose={onClose} />);
    await screen.findByText("Credit Memo");
    const drawer = screen.getByTestId("conclave-artifact-drawer");

    fireEvent.click(screen.getByRole("button", { name: "Expand view" }));
    expect(drawer.classList).toContain("is-full");
    expect(requestFullscreen).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(drawer.classList).not.toContain("is-full");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ArtifactDrawer switching between stored files", () => {
  const stored = (id: string, title: string, mode = "text"): ArtifactDetail => ({
    artifact: {
      artifact_id: id,
      space_id: "sp_1",
      name: mode === "image" ? `${id}.png` : `${id}.txt`,
      title,
      kind: mode,
      render_mode: mode,
      version: 1,
      uploaded_by: "alice",
    },
    versions: [{ artifact_id: id, version: 1, created_at: "2026-01-10T10:00:00Z" }],
    chunks: [],
    comments: [],
  });
  const props = { spaceId: "sp_1", me: "alice", onClose: vi.fn(), onSelectArtifact: vi.fn() };

  /** File A answers at once; file B's details wait until they are let through. */
  function mockFiles(mode?: string) {
    let releaseB = () => {};
    const bReady = new Promise<void>((resolve) => { releaseB = resolve; });
    vi.spyOn(api, "artifactDetail").mockImplementation(async (_space, id) => {
      if (id === "art_B") await bReady;
      return stored(id, id === "art_A" ? "File A" : "File B", mode);
    });
    const bytes = vi.spyOn(api, "artifactBytes").mockImplementation(async (id) => ({
      bytes: new TextEncoder().encode(`Text of ${id}`).buffer as ArrayBuffer,
      contentType: mode === "image" ? "image/png" : "text/plain",
    }));
    return { bytes, releaseB };
  }
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(reviewApi, "listReviews").mockResolvedValue([]);
  });

  it("shows and edits the next file's own text, not the previous file's", async () => {
    const { bytes, releaseB } = mockFiles();
    const { rerender } = render(<ArtifactDrawer {...props} artifactId="art_A" />);
    await screen.findByText("Text of art_A");

    rerender(<ArtifactDrawer {...props} artifactId="art_B" />);
    await settle();
    releaseB();
    await screen.findByText("File B");
    await settle();

    expect(screen.queryByText("Text of art_A")).toBeNull();
    expect(screen.getByText("Text of art_B")).toBeTruthy();
    expect(bytes.mock.calls.map(([id]) => id)).toEqual(["art_A", "art_B"]);

    fireEvent.click(screen.getByTestId("artifact-edit-tab"));
    const editor = (await screen.findByLabelText(/Document source editor/i)) as HTMLTextAreaElement;
    expect(editor.value).toBe("Text of art_B");
  });

  it("asks before leaving unsaved edits for another version, then opens that version's own text", async () => {
    const { releaseB } = mockFiles();
    const both = [stored("art_A", "File A").versions[0]!, { artifact_id: "art_B", version: 2, created_at: "2026-01-11T10:00:00Z" }];
    const detail = vi.mocked(api.artifactDetail).getMockImplementation()!;
    vi.mocked(api.artifactDetail).mockImplementation(async (...args) => ({ ...(await detail(...args)), versions: both }));
    const onSelectArtifact = vi.fn();
    const { rerender } = render(<ArtifactDrawer {...props} onSelectArtifact={onSelectArtifact} artifactId="art_A" />);
    await screen.findByText("Text of art_A");
    fireEvent.click(screen.getByTestId("artifact-edit-tab"));
    const editor = () => screen.getByLabelText(/Document source editor/i) as HTMLTextAreaElement;
    fireEvent.change(editor(), { target: { value: "My draft" } });

    fireEvent.change(screen.getByLabelText("Select document version"), { target: { value: "art_B" } });
    fireEvent.click(await screen.findByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onSelectArtifact).not.toHaveBeenCalled();
    expect(editor().value).toBe("My draft");

    fireEvent.change(screen.getByLabelText("Select document version"), { target: { value: "art_B" } });
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(onSelectArtifact).toHaveBeenCalledWith("art_B"));
    rerender(<ArtifactDrawer {...props} onSelectArtifact={onSelectArtifact} artifactId="art_B" />);
    await settle();
    releaseB();
    await screen.findByText("Text of art_B");
    fireEvent.click(screen.getByTestId("artifact-edit-tab"));
    expect(editor().value).toBe("Text of art_B");
  });

  it("shows the next picture, not the previous one", async () => {
    const { bytes, releaseB } = mockFiles("image");
    let n = 0;
    const createUrl = vi.fn(() => `blob:${++n}`);
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }));
    try {
      const { rerender, unmount } = render(<ArtifactDrawer {...props} artifactId="art_A" />);
      await screen.findByAltText("File A");

      rerender(<ArtifactDrawer {...props} artifactId="art_B" />);
      await settle();
      releaseB();
      await screen.findByAltText("File B");
      expect(bytes.mock.calls.map(([id]) => id)).toEqual(["art_A", "art_B"]);
      unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("loads the same file's text again when it is opened at another place", async () => {
    const { bytes } = mockFiles();
    const { rerender } = render(<ArtifactDrawer {...props} artifactId="art_A" />);
    await screen.findByText("Text of art_A");

    rerender(<ArtifactDrawer {...props} artifactId="art_A" initialFocusAnchor={{ kind: "text", quote: "Text" }} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /^Preview$/ }));
    await waitFor(() => expect(bytes).toHaveBeenCalledTimes(2));
    await settle();
    expect(screen.getByTestId("conclave-artifact-drawer").textContent).toContain("Text of art_A");
  });
});

describe("ArtifactDrawer when a stored file's text does not load", () => {
  const file = (id: string): ArtifactDetail => ({
    artifact: {
      artifact_id: id, space_id: "sp_1", name: `${id}.txt`, title: `File ${id}`, kind: "text", render_mode: "text",
      version: 1, uploaded_by: "alice",
    },
    versions: [{ artifact_id: id, version: 1, created_at: "2026-01-10T10:00:00Z" }],
    chunks: [],
    comments: [],
  });
  const props = { spaceId: "sp_1", me: "alice", onClose: vi.fn(), onSelectArtifact: vi.fn() };
  const answer = (text: string) => ({ bytes: new TextEncoder().encode(text).buffer as ArrayBuffer, contentType: "text/plain" });
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  const editor = () => screen.queryByLabelText(/Document source editor/i) as HTMLTextAreaElement | null;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(reviewApi, "listReviews").mockResolvedValue([]);
    vi.spyOn(api, "artifactDetail").mockImplementation(async (_space, id) => file(id));
  });

  it("opens no empty editor over it, and edits the real text once trying again works", async () => {
    const bytes = vi.spyOn(api, "artifactBytes").mockRejectedValue(new Error("offline"));
    render(<ArtifactDrawer {...props} artifactId="art_bad" />);
    await screen.findByText("File art_bad");
    await settle();
    fireEvent.click(screen.getByTestId("artifact-edit-tab"));
    await settle();
    expect(editor()).toBeNull();

    bytes.mockResolvedValue(answer("The real text"));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(editor()?.value).toBe("The real text"));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers to try again in Preview too", async () => {
    const bytes = vi.spyOn(api, "artifactBytes").mockRejectedValueOnce(new Error("offline"));
    bytes.mockResolvedValue(answer("The real text"));
    render(<ArtifactDrawer {...props} artifactId="art_bad" />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByText("The real text");
  });

  it("keeps an empty file editable, and its draft while looking at Comments", async () => {
    const bytes = vi.spyOn(api, "artifactBytes").mockImplementation(async () => answer(""));
    render(<ArtifactDrawer {...props} artifactId="art_empty" />);
    await screen.findByText("File art_empty");
    await settle();
    fireEvent.click(screen.getByTestId("artifact-edit-tab"));
    await waitFor(() => expect(editor()?.value).toBe(""));
    fireEvent.change(editor()!, { target: { value: "First words" } });

    fireEvent.click(screen.getByTestId("artifact-comments-tab"));
    await settle();
    fireEvent.click(screen.getByTestId("artifact-edit-tab"));
    await settle();
    expect(editor()?.value).toBe("First words");
    expect(bytes).toHaveBeenCalledTimes(1);
  });

  it("does not open the editor on text it could not read exactly, such as an Excel CSV that is not UTF-8", async () => {
    const latin1 = new Uint8Array([0x43, 0x61, 0x66, 0xe9]); // "Café" in Windows-1252
    vi.spyOn(api, "artifactBytes").mockResolvedValue({ bytes: latin1.buffer as ArrayBuffer, contentType: "text/csv" });
    render(<ArtifactDrawer {...props} artifactId="art_latin" />);
    await screen.findByText("Caf\ufffd");
    fireEvent.click(screen.getByTestId("artifact-edit-tab"));
    await settle();
    expect(editor()).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("can't be edited here");
  });
});

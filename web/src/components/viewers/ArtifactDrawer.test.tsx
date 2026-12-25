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

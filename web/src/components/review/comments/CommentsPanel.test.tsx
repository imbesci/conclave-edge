import { act, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { expect, it, vi } from "vitest";

import type { Artifact, ArtifactComment } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { SpaceContext } from "@/lib/rooms/space-context";
import { CommentsPanel } from "./CommentsPanel";

it("says so when only the first 25 comments are applied, and keeps the rest ticked", async () => {
  const comments = Array.from({ length: 31 }, (_, i) => ({
    comment_id: `c${i}`,
    artifact_id: "art_1",
    author: "ana",
    body: `Comment ${i}`,
    anchor: {},
    status: "open",
    created_at: "2026-12-24T10:00:00Z",
  })) as unknown as ArtifactComment[];
  const apply = vi.spyOn(reviewApi, "applyComments").mockResolvedValue({} as never);
  const warn = vi.spyOn(toast, "warning");
  render(
    <CommentsPanel
      spaceId="s1"
      me="ana"
      artifact={
        {
          artifact_id: "art_1",
          name: "memo.md",
          kind: "md",
          created_at: "",
          version: 1,
        } as unknown as Artifact
      }
      mode="markdown"
      versions={[]}
      comments={comments}
      reviews={[]}
      people={[]}
      blocks={[]}
      onClearPendingAnchor={() => {}}
      onSelectComment={() => {}}
      onCommentsChanged={() => {}}
      onReviewsChanged={() => {}}
      onOpenVersion={() => {}}
      onCompareVersions={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Tick all open" }));
  fireEvent.click(screen.getByTestId("apply-comments-toggle"));
  expect(screen.getByTestId("apply-comments-box").textContent).toContain(
    "Apply the first 25 of 31 open comments",
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Apply now" }));
  });
  expect(apply.mock.calls[0]![2].comment_ids).toHaveLength(25);
  expect(warn).toHaveBeenCalledWith("Applying the first 25 of 31 comments. Apply again for the rest.");
  expect(screen.getByTestId("apply-comments-toggle").textContent).toContain("(6)");
});

it("only shows the comments of a closed room", () => {
  const comment = {
    comment_id: "c1",
    artifact_id: "art_1",
    author: "ana",
    body: "Check this",
    anchor: {},
    status: "open",
    created_at: "2026-12-24T10:00:00Z",
  };
  const panel = (closed: boolean) => (
    <SpaceContext value={{ spaceId: "s1", me: "ana", closed }}>
      <CommentsPanel
        spaceId="s1"
        me="ana"
        artifact={
          {
            artifact_id: "art_1",
            name: "memo.md",
            kind: "md",
            created_at: "",
            version: 1,
          } as unknown as Artifact
        }
        mode="markdown"
        versions={[]}
        comments={[comment] as unknown as ArtifactComment[]}
        reviews={[]}
        people={[]}
        blocks={[]}
        onClearPendingAnchor={() => {}}
        onSelectComment={() => {}}
        onCommentsChanged={() => {}}
        onReviewsChanged={() => {}}
        onOpenVersion={() => {}}
        onCompareVersions={() => {}}
      />
    </SpaceContext>
  );
  const { rerender } = render(panel(false));
  expect(screen.queryByTestId("apply-comments-toggle")).not.toBeNull();
  expect(screen.queryAllByRole("textbox").length).toBeGreaterThan(0);
  rerender(panel(true));
  expect(screen.getByText("Check this")).toBeTruthy();
  expect(screen.queryByTestId("apply-comments-toggle")).toBeNull();
  expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  expect(screen.queryByRole("button", { name: /(Resolve|Edit|Delete) comment/ })).toBeNull();
});

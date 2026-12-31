import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { type TrackedChange } from "@/lib/review/review-types";
import { TrackedChangesPanel } from "./TrackedChangesPanel";

const CHANGES: TrackedChange[] = [
  {
    id: "tc_1",
    kind: "replace",
    place: "Paragraph 1",
    author: "Analyst",
    date: "2026-01-10T10:00:00Z",
    before: "4.5x",
    after: "4.25x",
    lead: "Leverage is ",
    trail: ".",
  },
  {
    id: "tc_2",
    kind: "insert",
    place: "Paragraph 2",
    author: "Analyst",
    date: "2026-01-10T10:05:00Z",
    before: "",
    after: "pro forma",
    lead: "Calculated ",
    trail: ".",
  },
];

function conflictError() {
  return new ApiError(409, "Newer version exists", {
    error: "newer_version",
    reason: "Someone saved v2 while you were reviewing.",
    artifact_id: "art_v2",
    version: 2,
  });
}

describe("TrackedChangesPanel (A69)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("replays reject-all payload when Save anyway is clicked after a 409 conflict", async () => {
    const settleSpy = vi
      .spyOn(reviewApi, "settleTrackedChanges")
      .mockRejectedValueOnce(conflictError())
      .mockResolvedValueOnce({
        artifact: { artifact_id: "art_v3", space_id: "sp_1", name: "memo.docx", kind: "docx", version: 3 },
        counts: { accepted: 0, rejected: 2, left: 0 },
      });

    const onSettled = vi.fn();
    render(
      <TrackedChangesPanel
        spaceId="sp_1"
        artifactId="art_v1"
        version={1}
        changes={CHANGES}
        loading={false}
        onSettled={onSettled}
        onOpenVersion={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Reject all/i }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Reject all" }),
    );
    const saveAnyway = await screen.findByRole("button", { name: /Save anyway/i });
    fireEvent.click(saveAnyway);

    await waitFor(() => expect(settleSpy).toHaveBeenCalledTimes(2));
    expect(settleSpy).toHaveBeenNthCalledWith(1, "sp_1", "art_v1", {
      all: "reject",
      remove_comments: false,
      only_if_latest: true,
    });
    expect(settleSpy).toHaveBeenNthCalledWith(2, "sp_1", "art_v1", {
      all: "reject",
      remove_comments: false,
      only_if_latest: false,
    });
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("replays accept-all payload even when individual changes are ticked", async () => {
    const settleSpy = vi
      .spyOn(reviewApi, "settleTrackedChanges")
      .mockRejectedValueOnce(conflictError())
      .mockResolvedValueOnce({
        artifact: { artifact_id: "art_v3", space_id: "sp_1", name: "memo.docx", kind: "docx", version: 3 },
        counts: { accepted: 2, rejected: 0, left: 0 },
      });

    render(
      <TrackedChangesPanel
        spaceId="sp_1"
        artifactId="art_v1"
        version={1}
        changes={CHANGES}
        loading={false}
        onSettled={vi.fn()}
        onOpenVersion={vi.fn()}
      />,
    );

    const card1 = screen.getByTestId("tracked-change-tc_1");
    fireEvent.click(card1.querySelectorAll("button")[1]!);
    fireEvent.click(screen.getByRole("button", { name: /Accept all/i }));

    const saveAnyway = await screen.findByRole("button", { name: /Save anyway/i });
    fireEvent.click(saveAnyway);

    await waitFor(() => expect(settleSpy).toHaveBeenCalledTimes(2));
    expect(settleSpy).toHaveBeenNthCalledWith(1, "sp_1", "art_v1", {
      all: "accept",
      remove_comments: false,
      only_if_latest: true,
    });
    expect(settleSpy).toHaveBeenNthCalledWith(2, "sp_1", "art_v1", {
      all: "accept",
      remove_comments: false,
      only_if_latest: false,
    });
  });

  it("replays exact ticked decisions and remove_comments flag on conflict retry", async () => {
    const settleSpy = vi
      .spyOn(reviewApi, "settleTrackedChanges")
      .mockRejectedValueOnce(conflictError())
      .mockResolvedValueOnce({
        artifact: { artifact_id: "art_v3", space_id: "sp_1", name: "memo.docx", kind: "docx", version: 3 },
        counts: { accepted: 0, rejected: 1, left: 1 },
      });

    render(
      <TrackedChangesPanel
        spaceId="sp_1"
        artifactId="art_v1"
        version={1}
        changes={CHANGES}
        loading={false}
        onSettled={vi.fn()}
        onOpenVersion={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Also remove Word margin comments/i));
    const card1 = screen.getByTestId("tracked-change-tc_1");
    fireEvent.click(card1.querySelectorAll("button")[1]!);
    fireEvent.click(screen.getByRole("button", { name: /Save 1 decision/i }));

    const saveAnyway = await screen.findByRole("button", { name: /Save anyway/i });
    fireEvent.click(saveAnyway);

    await waitFor(() => expect(settleSpy).toHaveBeenCalledTimes(2));
    expect(settleSpy).toHaveBeenNthCalledWith(2, "sp_1", "art_v1", {
      decisions: { tc_1: "reject" },
      remove_comments: true,
      only_if_latest: false,
    });
  });
});

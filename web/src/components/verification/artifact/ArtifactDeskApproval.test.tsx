import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { Artifact } from "@/lib/api";
import { verificationApi } from "@/lib/verification/verification-api";
import { type DeskApprovalList } from "@/lib/verification/verification-types";
import { ArtifactDeskApproval } from "./ArtifactDeskApproval";

const file = (id: string, version: number) =>
  ({ artifact_id: id, name: "memo.docx", kind: "docx", version }) as unknown as Artifact;
const signed = {
  approvals: [
    {
      desk_approval_id: "d1",
      approved_by: "ana",
      approved_by_name: "Ana",
      note: "",
      created_at: "2026-12-24T10:00:00Z",
      mine: false,
    },
  ],
  can_approve: true,
  why_not: null,
} as unknown as DeskApprovalList;
const unsigned = { approvals: [], can_approve: true, why_not: null } as unknown as DeskApprovalList;

it("never shows the sign-off of one version on another", async () => {
  const answers: Record<string, (d: DeskApprovalList) => void> = {};
  vi.spyOn(verificationApi, "getDeskApprovals").mockImplementation(
    (_, id) => new Promise((done) => (answers[id] = done)),
  );
  const { rerender } = render(<ArtifactDeskApproval artifact={file("v1", 1)} />);
  await act(async () => answers.v1!(signed));
  expect(screen.getByRole("button").textContent).toContain("Desk-approved");

  rerender(<ArtifactDeskApproval artifact={file("v2", 2)} />);
  expect(screen.queryByRole("button")).toBeNull();

  rerender(<ArtifactDeskApproval artifact={file("v1", 1)} />);
  const late = answers.v1!;
  rerender(<ArtifactDeskApproval artifact={file("v2", 2)} />);
  await act(async () => answers.v2!(unsigned));
  await act(async () => late(signed));
  await waitFor(() => expect(screen.getByRole("button").textContent).toBe("Desk-approve"));
});

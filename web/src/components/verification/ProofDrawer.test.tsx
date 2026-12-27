import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearClientCaches, type Message } from "@/lib/api";
import { SpaceContext } from "@/lib/space-context";
import { publishAnswerVerification, verificationApi } from "@/lib/verification";
import { ProofDrawer } from "./ProofDrawer";
import { computeOutdatedSources, type ProofTarget } from "./ProofContext";
import type { CitationIndex } from "@/lib/citations";
import type { Artifact } from "@/lib/api";

const makeMsg = (id: string, text: string): Message =>
  ({
    message_id: id,
    space_id: "sp_1",
    author: "agent",
    kind: "agent",
    body: { text },
    created_at: "2026-12-25T10:00:00Z",
  }) as unknown as Message;

describe("Unified ProofDrawer", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearClientCaches();
    vi.spyOn(verificationApi, "spaceStates").mockResolvedValue({ messages: {} });
  });

  it("prioritizes flagged claims first, supports Prev/Next issue stepping, shows Claimed vs Source + math trail, and keeps verified claims collapsed until toggled", () => {
    const msg = makeMsg(
      "msg_proof_1",
      "Net leverage is 4.1x. Covenant headroom is 18%. Pro-forma leverage drops 14.6%.",
    );
    publishAnswerVerification("msg_proof_1", {
      status: "done",
      total: 3,
      passed: 1,
      pending: 0,
      error: null,
      finished_at: "2026-12-25T10:00:05Z",
      can_check: true,
      flagged: [
        { n: 2, start: 22, end: 44, verdict: "unsupported", text: "Covenant headroom is 18%." },
        { n: 3, start: 45, end: 76, verdict: "partial", text: "Pro-forma leverage drops 14.6%." },
      ],
      claims: [
        {
          n: 1,
          start: 0,
          end: 21,
          kind: "sentence",
          text: "Net leverage is 4.1x.",
          context: "",
          verdict: "calculated",
          method: "agent",
          evidence: [],
          calculations: [
            {
              expression: "184.5 / 45.0",
              result: "4.1x",
              inputs: [
                {
                  name: "net_debt",
                  value: "$184.5M",
                  evidence: {
                    server: "room_files",
                    object_ref: "art_1#0",
                    artifact_id: "art_1",
                    page: 12,
                    quote: "Net debt totaled $184.5M",
                  },
                },
              ],
            },
          ],
          note: "Re-computed from Q4 net debt and LTM EBITDA.",
          passes: true,
          waiting: false,
        },
        {
          n: 2,
          start: 22,
          end: 44,
          kind: "sentence",
          text: "Covenant headroom is 18%.",
          context: "",
          verdict: "unsupported",
          method: "agent",
          evidence: [
            {
              server: "room_files",
              object_ref: "art_1#4",
              artifact_id: "art_1",
              page: 64,
              quote: "Covenant headroom stood at 12.5% as of Q4.",
            },
          ],
          calculations: [],
          note: "The credit review reports 12.5% headroom, not 18%.",
          passes: false,
          waiting: false,
        },
        {
          n: 3,
          start: 45,
          end: 76,
          kind: "sentence",
          text: "Pro-forma leverage drops 14.6%.",
          context: "",
          verdict: "partial",
          method: "agent",
          evidence: [],
          calculations: [],
          note: "Target reduction is 14.6% only if EBITDA stays flat.",
          passes: false,
          waiting: false,
        },
      ],
      approvals: [],
      can_approve: true,
      reports: [],
    });

    const onSelectClaim = vi.fn();
    const onTabChange = vi.fn();
    const onOpenArtifact = vi.fn();
    const target: ProofTarget = {
      message: msg,
      tab: "proof",
      focusedClaim: null,
      outdatedFiles: [
        {
          artifactId: "art_1",
          name: "Credit_Review.pdf",
          citedVersion: 1,
          latestVersion: 2,
          latestArtifactId: "art_2",
          uploadedAfterAnswer: true,
        },
      ],
    };

    render(
      <SpaceContext value={{ spaceId: "sp_1", me: "ana" }}>
        <ProofDrawer
          target={target}
          onClose={vi.fn()}
          onTabChange={onTabChange}
          onSelectClaim={onSelectClaim}
          onSelectCitation={vi.fn()}
          onOpenArtifact={onOpenArtifact}
        />
      </SpaceContext>,
    );

    // Defaults spotlight to highest-severity flagged claim (#2 unsupported) with verbatim source quote
    const spotlight = screen.getByTestId("conclave-proof-spotlight");
    expect(spotlight.textContent).toContain("Covenant headroom is 18%.");
    expect(spotlight.textContent).toContain("Covenant headroom stood at 12.5% as of Q4.");
    expect(spotlight.textContent).toContain("Page 64");

    // Version drift banner surfaces newer file with 1-click open
    fireEvent.click(screen.getByRole("button", { name: "Open v2 →" }));
    expect(onOpenArtifact).toHaveBeenCalledWith("art_2");

    // Stepper advances to next flagged claim (#3)
    fireEvent.click(screen.getByRole("button", { name: "Next issue" }));
    expect(onSelectClaim).toHaveBeenCalledWith(3);

    // Passing claims stay collapsed behind toggle while issues exist
    expect(screen.queryByText("Net leverage is 4.1x.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Verified · 1/i }));
    expect(screen.getByText("Net leverage is 4.1x.")).toBeTruthy();

    // Keyboard tablist navigation switches to Sources
    fireEvent.keyDown(screen.getByRole("tab", { name: /Proof/i }), { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenCalledWith("sources");
  });

  it("displays progressive Stage-1 verified count while checker agent is still running", () => {
    const msg = makeMsg("msg_proof_2", "Net leverage is 4.1x. Target drop is 14.6%.");
    publishAnswerVerification("msg_proof_2", {
      status: "checking",
      total: 2,
      passed: 1,
      pending: 1,
      error: null,
      finished_at: null,
      can_check: false,
      flagged: [],
      claims: [],
      approvals: [],
      can_approve: false,
      reports: [],
    });

    render(
      <SpaceContext value={{ spaceId: "sp_1", me: "ana" }}>
        <ProofDrawer
          target={{ message: msg, tab: "proof" }}
          onClose={vi.fn()}
          onTabChange={vi.fn()}
          onSelectClaim={vi.fn()}
          onSelectCitation={vi.fn()}
          onOpenArtifact={vi.fn()}
        />
      </SpaceContext>,
    );

    expect(screen.getByRole("status").textContent).toMatch(/1 of 2 verified · checking 1 more/i);
    expect(screen.getAllByText(/1 of 2 verified · checking 1 more/i).length).toBeGreaterThanOrEqual(1);
  });

  it("strips raw internal citation slugs from claim text and skips version drift when latest version is already cited", () => {
    const msg = makeMsg("msg_proof_3", "Debt is $100M (art_abc123#0).");
    publishAnswerVerification("msg_proof_3", {
      status: "done",
      total: 1,
      passed: 1,
      pending: 0,
      error: null,
      finished_at: "2026-12-25T10:00:05Z",
      can_check: true,
      flagged: [],
      claims: [
        {
          n: 1,
          start: 0,
          end: 29,
          kind: "sentence",
          text: "Debt is **$100M** (art_abc123#0, art_def456#1).",
          context: "",
          verdict: "supported",
          method: "rule",
          evidence: [],
          calculations: [],
          note: "",
          passes: true,
          waiting: false,
        },
      ],
      approvals: [],
      can_approve: false,
      reports: [],
    });

    render(
      <SpaceContext value={{ spaceId: "sp_1", me: "ana" }}>
        <ProofDrawer
          target={{ message: msg, tab: "proof" }}
          onClose={vi.fn()}
          onTabChange={vi.fn()}
          onSelectClaim={vi.fn()}
          onSelectCitation={vi.fn()}
          onOpenArtifact={vi.fn()}
        />
      </SpaceContext>,
    );

    const spotlight = screen.getByTestId("conclave-proof-spotlight");
    expect(spotlight.textContent).toContain("Debt is $100M.");
    expect(spotlight.textContent).not.toContain("art_abc123");

    // Version drift must not fire when both v1 and v2 are cited (v1-vs-v2 comparison) or only uncited read
    const files = [
      { artifact_id: "art_v1", series_id: "s1", name: "Memo.pdf", version: 1, created_at: "2026-12-25T09:00:00Z" },
      { artifact_id: "art_v2", series_id: "s1", name: "Memo.pdf", version: 2, created_at: "2026-12-25T11:00:00Z" },
    ] as unknown as Artifact[];
    const bothCited = {
      cited: [{ artifactId: "art_v1" }, { artifactId: "art_v2" }],
      others: [],
    } as unknown as CitationIndex;
    expect(computeOutdatedSources(bothCited, files, "2026-12-25T10:00:00Z")).toEqual([]);
    const onlyUncited = { cited: [], others: [{ artifactId: "art_v1" }] } as unknown as CitationIndex;
    expect(computeOutdatedSources(onlyUncited, files, "2026-12-25T10:00:00Z")).toEqual([]);
    const onlyOldCited = { cited: [{ artifactId: "art_v1" }], others: [] } as unknown as CitationIndex;
    expect(computeOutdatedSources(onlyOldCited, files, "2026-12-25T10:00:00Z")).toMatchObject([
      { artifactId: "art_v1", citedVersion: 1, latestVersion: 2, uploadedAfterAnswer: true },
    ]);
  });
});

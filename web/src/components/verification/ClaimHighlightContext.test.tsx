import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Markdown } from "@/components/viewers/Markdown";
import { clearClientCaches, type Message } from "@/lib/api";
import { SpaceContext } from "@/lib/space-context";
import { publishAnswerVerification, verificationApi } from "@/lib/verification";
import { MessageVerificationScope } from "./ClaimHighlightContext";
import { ProofActionsContext } from "./ProofContext";

/** Compute UTF-16 code-unit index of `needle` (matching Core's `_utf16` storage contract). */
function utf16IndexOf(str: string, needle: string, occurrence = 0): [number, number] {
  let from = 0;
  for (let seen = 0; ; seen++) {
    const idx = str.indexOf(needle, from);
    if (idx < 0) throw new Error(`Needle ${needle} (occurrence ${occurrence}) not found`);
    if (seen === occurrence) return [idx, idx + needle.length];
    from = idx + 1;
  }
}

function makeMessage(id: string, text: string, thinking?: string): Message {
  return {
    message_id: id,
    space_id: "sp_1",
    author: "analyst",
    kind: "agent",
    body: { text, ...(thinking ? { thinking } : {}) },
    created_at: "2026-01-10T10:00:00Z",
  } as any;
}

describe("ClaimHighlightContext positional & word-edge matching (A68)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearClientCaches();
    vi.spyOn(verificationApi, "spaceStates").mockResolvedValue({ messages: {} });
  });

  it("marks only the flagged table cell '5%' and never marks '15%' or other '5%' occurrences", async () => {
    const answer = [
      "| Metric | Rate |",
      "| --- | --- |",
      "| Fee | 5% |",
      "| Margin | 15% |",
      "| Tax | 5% |",
      "",
      "Overall margin was 15% and the fee cap is 5%.",
    ].join("\n");

    const [start, end] = utf16IndexOf(answer, "5%", 0); // Fee cell only
    publishAnswerVerification("msg_1", {
      status: "done",
      total: 1,
      passed: 0,
      error: null,
      finished_at: "2026-01-10T10:00:05Z",
      can_check: true,
      flagged: [{ n: 1, start, end, verdict: "unsupported", text: "5%" }],
      approvals: [],
      can_approve: false,
      reports: [],
    });

    const { container } = render(
      <SpaceContext value={{ spaceId: "sp_1", me: "alice" }}>
        <MessageVerificationScope message={makeMessage("msg_1", answer)}>
          <Markdown content={answer} />
        </MessageVerificationScope>
      </SpaceContext>,
    );

    await waitFor(() => {
      const marks = container.querySelectorAll("mark.verif-claim-mark");
      expect(marks.length).toBe(1);
      expect(marks[0]!.textContent).toBe("5%");
      // Must be inside the Fee row, NOT Margin (15%), Tax (5%), or paragraph
      const row = marks[0]!.closest("tr");
      expect(row?.textContent).toContain("Fee");
    });
  });

  it("indexes UTF-16 offsets directly without double-converting when surrogate pairs precede the claim", async () => {
    // Three astral code points (6 UTF-16 code units vs 3 Python code points) — core already stores UTF-16 via _utf16.
    const answer = [
      "Summary \u{1F4CA}\u{1F4C8}\u{1F4B0} table:",
      "",
      "| Row | Rate |",
      "| --- | --- |",
      "| Alpha | 5% |",
      "| Beta | 5% |",
    ].join("\n");

    const [start, end] = utf16IndexOf(answer, "5%", 1); // Beta row (2nd occurrence of 5%)
    publishAnswerVerification("msg_2", {
      status: "done",
      total: 1,
      passed: 0,
      error: null,
      finished_at: "2026-01-10T10:00:05Z",
      can_check: true,
      flagged: [{ n: 2, start, end, verdict: "unsupported", text: "5%" }],
      approvals: [],
      can_approve: false,
      reports: [],
    });

    const { container } = render(
      <SpaceContext value={{ spaceId: "sp_1", me: "alice" }}>
        <MessageVerificationScope message={makeMessage("msg_2", answer)}>
          <Markdown content={answer} />
        </MessageVerificationScope>
      </SpaceContext>,
    );

    const marks = container.querySelectorAll("mark.verif-claim-mark");
    expect(marks.length).toBe(1);
    expect(marks[0]!.closest("tr")?.textContent).toContain("Beta");
  });

  it("respects word edges and picks the right occurrence inside a paragraph", async () => {
    const answer = "Margin was 15% and spread was 2.5%, while fee was 5% vs target 5%.";
    const [start, end] = utf16IndexOf(answer, "5%", 3); // 0=15%, 1=2.5%, 2=first 5%, 3=second 5% ("target 5%")

    publishAnswerVerification("msg_3", {
      status: "done",
      total: 1,
      passed: 0,
      error: null,
      finished_at: "2026-01-10T10:00:05Z",
      can_check: true,
      flagged: [{ n: 3, start, end, verdict: "unsupported", text: "5%" }],
      approvals: [],
      can_approve: false,
      reports: [],
    });

    const { container } = render(
      <SpaceContext value={{ spaceId: "sp_1", me: "alice" }}>
        <MessageVerificationScope message={makeMessage("msg_3", answer)}>
          <Markdown content={answer} />
        </MessageVerificationScope>
      </SpaceContext>,
    );

    const marks = container.querySelectorAll("mark.verif-claim-mark");
    expect(marks.length).toBe(1);
    expect(marks[0]!.textContent).toBe("5%");
    // The text immediately before the mark should end with "target "
    expect(marks[0]!.previousSibling?.textContent?.endsWith("target ")).toBe(true);
  });

  it("does not highlight claims inside a separate Reasoning markdown block", () => {
    const answer = "Leverage is 5%.";
    const thinking = "Checking if leverage is 5% from filing.";
    const [start, end] = utf16IndexOf(answer, "5%", 0);

    publishAnswerVerification("msg_4", {
      status: "done",
      total: 1,
      passed: 0,
      error: null,
      finished_at: "2026-01-10T10:00:05Z",
      can_check: true,
      flagged: [{ n: 1, start, end, verdict: "unsupported", text: "5%" }],
      approvals: [],
      can_approve: false,
      reports: [],
    });

    const { container } = render(
      <SpaceContext value={{ spaceId: "sp_1", me: "alice" }}>
        <MessageVerificationScope message={makeMessage("msg_4", answer, thinking)}>
          <div data-testid="thinking">
            <Markdown content={thinking} />
          </div>
          <div data-testid="answer">
            <Markdown content={answer} />
          </div>
        </MessageVerificationScope>
      </SpaceContext>,
    );

    expect(container.querySelectorAll('[data-testid="thinking"] mark.verif-claim-mark').length).toBe(0);
    expect(container.querySelectorAll('[data-testid="answer"] mark.verif-claim-mark').length).toBe(1);
  });

  it("marks a claim that runs through bold text, escapes and entities, and only that claim", async () => {
    const answer = "Before. The **net** fee \\* is A&amp;B 5% today. After 5%.";
    const claim = "The **net** fee \\* is A&amp;B 5% today.";
    const [start, end] = utf16IndexOf(answer, claim, 0);
    publishAnswerVerification("msg_5", {
      status: "done",
      total: 1,
      passed: 0,
      error: null,
      finished_at: "2026-01-10T10:00:05Z",
      can_check: true,
      flagged: [{ n: 1, start, end, verdict: "unsupported", text: claim }],
      approvals: [],
      can_approve: false,
      reports: [],
    });
    const { container } = render(
      <SpaceContext value={{ spaceId: "sp_1", me: "alice" }}>
        <MessageVerificationScope message={makeMessage("msg_5", answer)}>
          <Markdown content={answer} />
        </MessageVerificationScope>
      </SpaceContext>,
    );
    const marked = Array.from(container.querySelectorAll("mark.verif-claim-mark"), (m) => m.textContent).join("");
    expect(marked).toBe("The net fee * is A&B 5% today.");
    expect(container.textContent).toBe("Before. The net fee * is A&B 5% today. After 5%.");
  });

  it("renders passing/calculated spans as quiet clickable spans without inflating flagged mark count", () => {
    const answer = "Net leverage is 4.1x and headroom is 18%.";
    const [s1, e1] = utf16IndexOf(answer, "Net leverage is 4.1x", 0);
    const [s2, e2] = utf16IndexOf(answer, "headroom is 18%", 0);
    publishAnswerVerification("msg_6", {
      status: "done",
      total: 2,
      passed: 1,
      pending: 0,
      error: null,
      finished_at: "2026-01-10T10:00:05Z",
      can_check: true,
      flagged: [{ n: 2, start: s2, end: e2, verdict: "unsupported", text: "headroom is 18%" }],
      spans: [
        {
          n: 1,
          start: s1,
          end: e1,
          verdict: "calculated",
          method: "agent",
          passes: true,
          waiting: false,
          has_calc: true,
          source_count: 1,
          text: "Net leverage is 4.1x",
        },
        {
          n: 2,
          start: s2,
          end: e2,
          verdict: "unsupported",
          method: "agent",
          passes: false,
          waiting: false,
          has_calc: false,
          source_count: 1,
          text: "headroom is 18%",
        },
      ],
      approvals: [],
      can_approve: false,
      reports: [],
    });

    const { container } = render(
      <SpaceContext value={{ spaceId: "sp_1", me: "alice" }}>
        <MessageVerificationScope message={makeMessage("msg_6", answer)}>
          <Markdown content={answer} />
        </MessageVerificationScope>
      </SpaceContext>,
    );

    const flaggedMarks = container.querySelectorAll("mark.verif-claim-mark");
    const passSpans = container.querySelectorAll("span.verif-claim-pass");
    expect(flaggedMarks.length).toBe(1);
    expect(flaggedMarks[0]!.textContent).toBe("headroom is 18%");
    expect(passSpans.length).toBe(1);
    expect(passSpans[0]!.textContent).toBe("Net leverage is 4.1x");
    expect(passSpans[0]!.getAttribute("data-verdict")).toBe("calculated");
  });

  it("stops inline citation clicks nested inside a claim from bubbling to Proof and keeps only one tab stop per multi-fragment claim", () => {
    const answer = "Net **leverage** is 4.1x (doc-review#0).";
    const [start, end] = utf16IndexOf(answer, "Net **leverage** is 4.1x (doc-review#0).", 0);
    const openSource = vi.fn();
    const openProof = vi.fn();
    publishAnswerVerification("msg_7", {
      status: "done",
      total: 1,
      passed: 1,
      pending: 0,
      error: null,
      finished_at: "2026-01-10T10:00:05Z",
      can_check: true,
      flagged: [],
      spans: [
        {
          n: 1,
          start,
          end,
          verdict: "supported",
          method: "rule",
          passes: true,
          waiting: false,
          has_calc: false,
          source_count: 1,
          text: "Net **leverage** is 4.1x",
        },
      ],
      approvals: [],
      can_approve: false,
      reports: [],
    });

    const { container } = render(
      <SpaceContext value={{ spaceId: "sp_1", me: "alice" }}>
        <ProofActionsContext
          value={{
            openProof,
            closeProof: vi.fn(),
            setProofTab: vi.fn(),
            selectProofClaim: vi.fn(),
            selectProofCitation: vi.fn(),
          }}
        >
          <MessageVerificationScope message={makeMessage("msg_7", answer)}>
            <Markdown
              content={answer}
              refs={(id) => (id === "doc-review#0" ? { n: 1, label: "Doc Review", open: openSource } : null)}
            />
          </MessageVerificationScope>
        </ProofActionsContext>
      </SpaceContext>,
    );

    // Only the first word-bearing fragment gets tabIndex="0" (not punctuation-only "." or subsequent fragments)
    const focusableClaimEls = container.querySelectorAll('span.verif-claim-pass[tabindex="0"]');
    expect(focusableClaimEls.length).toBe(1);

    // Clicking the nested inline [1] citation must call openSource and NOT bubble to openProof
    const citeBtn = container.querySelector("button.md-ref") as HTMLButtonElement;
    expect(citeBtn).toBeTruthy();
    citeBtn.click();
    expect(openSource).toHaveBeenCalledTimes(1);
    expect(openProof).not.toHaveBeenCalled();

    // Clicking the claim span itself opens Proof
    (focusableClaimEls[0] as HTMLElement).click();
    expect(openProof).toHaveBeenCalledTimes(1);
  });
});

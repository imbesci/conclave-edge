import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Markdown } from "@/components/viewers/Markdown";
import { clearClientCaches, type Message } from "@/lib/api";
import { SpaceContext } from "@/lib/space-context";
import { publishAnswerVerification, verificationApi } from "@/lib/verification";
import { MessageVerificationScope } from "./ClaimHighlightContext";

/** Compute Python-style Unicode code-point index of `needle` starting from `fromCodePoint`. */
function pyIndexOf(str: string, needle: string, occurrence = 0): [number, number] {
  const cps = Array.from(str);
  const needleCps = Array.from(needle);
  let seen = 0;
  for (let i = 0; i <= cps.length - needleCps.length; i++) {
    let ok = true;
    for (let j = 0; j < needleCps.length; j++) {
      if (cps[i + j] !== needleCps[j]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      if (seen === occurrence) return [i, i + needleCps.length];
      seen += 1;
    }
  }
  throw new Error(`Needle ${needle} (occurrence ${occurrence}) not found`);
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

    const [start, end] = pyIndexOf(answer, "5%", 0); // Fee cell only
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

  it("converts Python code-point offsets to UTF-16 offsets when surrogate pairs precede the claim", async () => {
    // Three astral code points (6 UTF-16 code units vs 3 Python code points)
    const answer = [
      "Summary \u{1F4CA}\u{1F4C8}\u{1F4B0} table:",
      "",
      "| Row | Rate |",
      "| --- | --- |",
      "| Alpha | 5% |",
      "| Beta | 5% |",
    ].join("\n");

    const [start, end] = pyIndexOf(answer, "5%", 1); // Beta row (2nd occurrence of 5%)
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
    const [start, end] = pyIndexOf(answer, "5%", 3); // 0=15%, 1=2.5%, 2=first 5%, 3=second 5% ("target 5%")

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
    const [start, end] = pyIndexOf(answer, "5%", 0);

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
    const [start, end] = pyIndexOf(answer, claim, 0);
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
});

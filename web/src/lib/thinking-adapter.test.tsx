import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Artifact } from "./api";
import type { RunStep } from "./run-steps";
import {
  buildRunThinkingSteps,
  groupedCitationToSource,
  runStepToThinkingSource,
} from "./thinking-adapter";
import { RunThinkingTrace, toolIconFor } from "@/components/space/RunTrace";

const ROOM_FILES: Artifact[] = [
  {
    artifact_id: "art_q4_model",
    name: "Q4_LBO_Model.xlsx",
    title: "Q4 LBO Model.xlsx",
  } as Artifact,
  {
    artifact_id: "art_cim",
    name: "Project_Atlas_CIM.pdf",
    title: "Project Atlas CIM.pdf",
  } as Artifact,
];

describe("thinking-adapter (real harness formats & Fable 5.2 audit regressions)", () => {
  it("parses real harness arg keys, resolves room files, deduplicates repeated reads, and coalesces reads (H3)", () => {
    const steps: RunStep[] = [
      { id: "1", tool: "store1.search", label: "Search Warehouse", status: "done", args: "query=Northwind leverage" },
      { id: "2", tool: "room_files.read", label: "Read uploaded room file", status: "done", args: "artifact=art_q4_model · sheet=Summary" },
      { id: "3", tool: "room_files.read", label: "Read uploaded room file", status: "done", args: "artifact=art_q4_model · sheet=Debt" },
      { id: "4", tool: "artifacts.read", label: "Read artifact", status: "done", args: "artifact=art_unknown · page=4", detail: "Credit_Memo.pdf · page 4" },
      { id: "5", tool: "docs.read", label: "Read Research Document", status: "done", args: "doc=doc_12 · title=Q1/Q2 comparison" },
      { id: "6", tool: "web.fetch", label: "Fetch page", status: "done", args: "url=https://en.wikipedia.org/wiki/Lisbon" },
      { id: "7", tool: "sandbox.python", label: "Run Python", status: "running", args: "code=print(1)" },
    ];

    const timeline = buildRunThinkingSteps(steps, { isActive: true, files: ROOM_FILES });
    expect(timeline).toHaveLength(2);

    const searchStep = timeline[0]!;
    expect(searchStep.kind).toBe("search");
    expect(searchStep.label).toBe("Searched");
    expect(searchStep.status).toBe("done");
    // Repeated reads of art_q4_model collapsed into one chip; title "Q1/Q2 comparison" NOT split on "/" (L5)
    expect(searchStep.sources?.map((s) => [s.provider, s.providerName, s.title])).toEqual([
      ["store1", "Warehouse", "Northwind leverage"],
      ["excel", undefined, "Q4 LBO Model.xlsx (Summary)"],
      ["pdf", undefined, "Credit_Memo.pdf"],
      ["docs", "Research", "Q1/Q2 comparison"],
      ["wikipedia", "Wikipedia", "Lisbon"],
    ]);

    const codeStep = timeline[1]!;
    expect(codeStep.status).toBe("active");
    expect(codeStep.label).toBe("Running Python");
  });

  it("never labels write/send actions as Searched and rejects mixed read/write groups (H4)", () => {
    const steps: RunStep[] = [
      { id: "1", tool: "slack.post_message", label: "Post update to Slack", status: "done", replaySafe: false, args: "channel=#deals" },
      { id: "2", tool: "actions.email_send", label: "Email Send", status: "done", replaySafe: false, args: "subject=Deal update" },
      { id: "3", tool: "jira.create_issue", label: "Create Jira ticket", status: "done", args: "title=Fix covenant" },
    ];

    const timeline = buildRunThinkingSteps(steps, { isActive: false });
    expect(timeline.every((s) => s.kind !== "search")).toBe(true);
    expect(timeline.every((s) => s.label !== "Searched")).toBe(true);
  });

  it("settles unfinished steps as errors on failed/cancelled runs and maps queued/waiting accurately (M2)", () => {
    const waitingSteps: RunStep[] = [
      { id: "1", tool: "sandbox.python", label: "Queued python", status: "queued" },
      { id: "2", tool: "actions.email_send", label: "Email Send", status: "waiting", detail: "Waiting for Ana to approve" },
    ];
    const live = buildRunThinkingSteps(waitingSteps, { isActive: true, runOutcome: "running" });
    expect(live[0]?.status).toBe("pending");
    expect(live[1]?.detail).toBe("Waiting for Ana to approve");

    const interrupted = buildRunThinkingSteps(
      [{ id: "3", tool: "sandbox.python", label: "Run Python", status: "running" }],
      { isActive: false, runOutcome: "cancelled" },
    );
    expect(interrupted[0]?.status).toBe("error");
    expect(interrupted[0]?.detail).toContain("Stopped");
  });

  it("does not turn a merged search row red when only one search group failed, and sums failure counts (M3)", () => {
    const steps: RunStep[] = [
      { id: "1", tool: "store1.search", label: "Warehouse", status: "done", args: "query=EBITDA" },
      { id: "2", tool: "bloomberg_mcp.quote", label: "Bloomberg", status: "failed", args: "ticker=IG5Y", error: "503 timeout" },
    ];
    const timeline = buildRunThinkingSteps(steps, { isActive: false, runOutcome: "done" });
    expect(timeline).toHaveLength(1);
    expect(timeline[0]?.status).toBe("done");
    expect(timeline[0]?.detail).toBe("1 step failed: 503 timeout");
  });

  it("only attaches URLs from explicit url args matching the provider or web tools (M4)", () => {
    const fromQuery = runStepToThinkingSource({
      id: "1",
      tool: "store1.search",
      label: "Search",
      status: "done",
      args: "query=check https://evil.example/phish",
    });
    expect(fromQuery?.url).toBeUndefined();

    const mismatchedExplicit = runStepToThinkingSource({
      id: "2",
      tool: "slack.search",
      label: "Search Slack",
      status: "done",
      args: "url=https://evil.example/phish",
    });
    expect(mismatchedExplicit?.url).toBeUndefined();

    const webFetch = runStepToThinkingSource({
      id: "3",
      tool: "web.fetch",
      label: "Fetch",
      status: "done",
      args: "url=https://en.wikipedia.org/wiki/Lisbon",
    });
    expect(webFetch?.url).toBe("https://en.wikipedia.org/wiki/Lisbon");
  });

  it("provides stable announcement text without line counters during writing phase (M5)", () => {
    const active = buildRunThinkingSteps(
      [{ id: "1", tool: "docs.search", label: "Search docs", status: "done", args: "query=covenants" }],
      { isActive: true, phase: "writing", writing: { tool: "sandbox.python", lines: 140 } },
    );
    const livePhase = active[active.length - 1]!;
    expect(livePhase.label).toBe("Writing code · 140 lines");
    expect(livePhase.announcement).toBe("Writing code");
  });

  it("shows failed count in collapsed RunThinkingTrace header and keeps lead tool inspection with subagents (H2, M9)", () => {
    const steps: RunStep[] = [
      { id: "r1", tool: "sandbox.python", label: "Lead calc", status: "failed", error: "ZeroDivisionError", taskId: "root" },
      { id: "d1", tool: "delegate.researcher", label: "Delegate", status: "done", taskId: "root", childTaskId: "sub1", args: "Find comps" },
      { id: "a1", tool: "docs.read", label: "Read comp", status: "done", taskId: "sub1", parentTaskId: "root", role: "researcher" },
    ];
    render(<RunThinkingTrace steps={steps} rootTaskId="root" isActive={false} runOutcome="done" />);

    // Collapsed header surfaces failure count even though run ended done
    expect(screen.getByText("· 1 failed")).toBeTruthy();

    // Expand trace -> Inspect lead tool call is available even when subagents exist
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const inspectBtn = screen.getByRole("button", { name: /Inspect 1 lead tool call/i });
    fireEvent.click(inspectBtn);
    expect(screen.getByText("Lead calc")).toBeTruthy();

    // M9: unknown prefix gets Cpu icon, not SourceBadge web globe
    const unknownIcon = toolIconFor("custom_internal_tool.run");
    const { container } = render(<>{unknownIcon}</>);
    expect(container.querySelector('[data-source-provider="web"]')).toBeNull();

    // Citation file badge mapping
    const excelSrc = groupedCitationToSource({
      key: "file:art_1",
      server: "room_files",
      baseRef: "art_1",
      label: "LBO_Model.xlsx",
      badge: "Room file",
      artifactId: "art_1",
      items: [{ server: "room_files", object_ref: "art_1#0", title: "LBO_Model.xlsx" }],
    });
    expect(excelSrc.provider).toBe("excel");
  });
});

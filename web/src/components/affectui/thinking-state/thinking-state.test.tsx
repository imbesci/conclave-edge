import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { safeImageUrl, SourceBadge } from "../source-badge/source-badge";
import { SourceStack } from "../source-badge/SourceStack";
import { SourceChip } from "../source-badge/SourceChip";
import { resolveSourceProvider } from "../source-badge/source-badge-helpers";
import { ThinkingState } from "./thinking-state";
import { formatThinkingElapsed } from "./LiveElapsedTimer";
import type { ThinkingStep, ThinkingSource } from "./thinking-state-types";

const DEMO_SOURCES: ThinkingSource[] = [
  { id: "s1", provider: "slack", providerName: "Slack", title: "#team-offsite" },
  { id: "s2", provider: "x", providerName: "X", title: "@lisbonguide" },
  { id: "s3", provider: "notion", providerName: "Notion", title: "Offsite plan" },
  { id: "s4", provider: "wikipedia", providerName: "Wikipedia", title: "Lisbon" },
  { id: "s5", provider: "google-calendar", providerName: "Calendar", title: "Team availability" },
  { id: "s6", provider: "gmail", providerName: "Gmail", title: "Flight quotes" },
  { id: "s7", provider: "google-drive", providerName: "Drive", title: "Q3 budget.xlsx" },
];

const DEMO_STEPS: ThinkingStep[] = [
  { id: "search", kind: "search", label: "Searched", status: "done", sources: DEMO_SOURCES },
  { id: "read", label: "Reading 7 sources about the trip", status: "done" },
  { id: "compare", label: "Comparing flights and hotels", status: "done" },
  { id: "calendar", label: "Checking dates against the team calendar", status: "done" },
  { id: "draft", label: "Drafting the offsite agenda", status: "active" },
];

describe("resolveSourceProvider (M3, M4, prototype safety & edge cases)", () => {
  it("resolves explicit providers, Conclave tool prefixes, domains, MIME types, and file extensions", () => {
    expect(resolveSourceProvider({ provider: "slack" })).toBe("slack");
    expect(resolveSourceProvider({ provider: "twitter" })).toBe("x");
    expect(resolveSourceProvider({ provider: "store1.search" })).toBe("store1");
    expect(resolveSourceProvider({ provider: "bloomberg_mcp" })).toBe("bloomberg");
    expect(resolveSourceProvider({ provider: "onedrive_business" })).toBe("onedrive");
    expect(resolveSourceProvider({ provider: "outlook_calendar" })).toBe("outlook");
    expect(resolveSourceProvider({ provider: "confluence_wiki" })).toBe("confluence");
    expect(resolveSourceProvider({ provider: "microsoft_excel" })).toBe("excel");
    expect(resolveSourceProvider({ provider: "microsoft-word" })).toBe("word");
    expect(resolveSourceProvider({ provider: "google_docs" })).toBe("google-docs");
    expect(resolveSourceProvider({ provider: "google_sheets" })).toBe("google-sheets");
    expect(resolveSourceProvider({ url: "https://en.wikipedia.org/wiki/Lisbon" })).toBe("wikipedia");
    expect(resolveSourceProvider({ url: "https://acme.atlassian.net/wiki/spaces/ENG" })).toBe("confluence");
    expect(resolveSourceProvider({ url: "https://acme.atlassian.net/browse/ENG-42" })).toBe("jira");
    expect(resolveSourceProvider({ url: "https://docs.google.com/spreadsheets/d/abc" })).toBe(
      "google-sheets",
    );
    expect(resolveSourceProvider({ url: "https://acme.sharepoint.com/sites/deals" })).toBe("sharepoint");
    expect(resolveSourceProvider({ url: "https://example.org/reports/annual.pdf" })).toBe("pdf");
    expect(resolveSourceProvider({ filename: "Q4_Model.xlsx" })).toBe("excel");
    expect(resolveSourceProvider({ filename: "Credit_Memo.pdf" })).toBe("pdf");
    expect(resolveSourceProvider({ filename: "Board_Deck.pptx" })).toBe("powerpoint");
    expect(resolveSourceProvider({ mimeType: "application/vnd.google-apps.spreadsheet" })).toBe(
      "google-sheets",
    );
  });

  it("prevents false-positive substring misattribution, generic overrides, domain spoofing, and prototype leaks", () => {
    expect(resolveSourceProvider({ provider: "password_manager" })).toBe("web");
    expect(resolveSourceProvider({ provider: "keyword_search" })).toBe("web");
    expect(resolveSourceProvider({ provider: "transactions_db" })).toBe("web");
    expect(resolveSourceProvider({ provider: "linear_regression" })).toBe("web");

    expect(resolveSourceProvider({ provider: "web", url: "https://github.com/org/repo" })).toBe("github");
    expect(
      resolveSourceProvider({ provider: "google_search", url: "https://en.wikipedia.org/wiki/Lisbon" }),
    ).toBe("wikipedia");

    expect(resolveSourceProvider({ url: "https://google.evil.com/search" })).toBe("web");
    expect(resolveSourceProvider({ url: "https://accounts.google.com.attacker.io/login" })).toBe("web");
    expect(resolveSourceProvider({ url: "https://evilatlassian.net/wiki/spaces/SEC" })).toBe("web");
    expect(resolveSourceProvider({ url: "https://acme.atlassian.net/browse/ENG-1?next=/wiki" })).toBe("jira");
    expect(resolveSourceProvider({ url: "https://docs.google.com/document/d/1?ref=/spreadsheets" })).toBe(
      "google-docs",
    );

    expect(resolveSourceProvider({ url: "/github.com/org/repo" })).toBe("web");
    expect(resolveSourceProvider({ filename: "sql" })).toBe("web");
    expect(resolveSourceProvider({ filename: "query.sql" })).toBe("postgresql");
    expect(resolveSourceProvider({ provider: "constructor" })).toBe("web");
    expect(resolveSourceProvider({ provider: "toString" })).toBe("web");
    expect(resolveSourceProvider({ provider: "__proto__" })).toBe("web");
  });
});

describe("SourceBadge & SourceChip security & recovery (M2, M5, M11)", () => {
  it("validates imageUrl defensively and recovers when imageUrl changes after an error", () => {
    expect(safeImageUrl("https://tracker.example/p.gif")).toBeUndefined();
    expect(safeImageUrl("/api/spaces/123/secret")).toBeUndefined();
    expect(safeImageUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeImageUrl("data:text/html,<script>")).toBeUndefined();

    const dataPng1 = "data:image/png;base64,AAAA";
    const dataPng2 = "data:image/png;base64,BBBB";
    expect(safeImageUrl(dataPng1)).toBe(dataPng1);
    expect(safeImageUrl("blob:http://localhost/123")).toBe("blob:http://localhost/123");
    expect(safeImageUrl("/assets/icon.png")).toBe("/assets/icon.png");

    const { container, rerender } = render(
      <SourceBadge provider="slack" imageUrl="https://tracker.example/p.gif" />,
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).not.toBe("https://tracker.example/p.gif");

    rerender(<SourceBadge provider="store1" imageUrl={dataPng1} />);
    const customImg = container.querySelector("img");
    expect(customImg?.getAttribute("src")).toBe(dataPng1);
    fireEvent.error(customImg!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).toBeTruthy();

    rerender(<SourceBadge provider="store1" imageUrl={dataPng2} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(dataPng2);
  });

  it("blocks unsafe href protocols and exposes provider name to screen readers when providerName is omitted", () => {
    const { rerender } = render(
      <SourceChip source={{ id: "u1", title: "Unsafe", url: "javascript:alert(1)" }} />,
    );
    expect(screen.queryByRole("link")).toBeNull();

    rerender(
      <SourceChip source={{ id: "u2", title: "Lisbon", url: "https://en.wikipedia.org/wiki/Lisbon" }} />,
    );
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("https://en.wikipedia.org/wiki/Lisbon");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.textContent).toContain("Wikipedia");
    expect(link.textContent).toContain("Lisbon");
  });
});

describe("ThinkingState", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("decouples polite live region from ticking timer and renders semantic steps & persistent focus toggle (H1, M6, M11)", () => {
    const onSourceClick = vi.fn();
    render(
      <ThinkingState
        status="thinking"
        steps={DEMO_STEPS}
        elapsedSeconds={7}
        maxVisibleSources={4}
        onSourceClick={onSourceClick}
      />,
    );

    const root = screen.getByTestId("thinking-state");
    expect(root.getAttribute("role")).toBe("group");
    const liveRegion = screen.getByRole("status");
    expect(liveRegion.textContent).toBe("Thinking: Drafting the offsite agenda");
    expect(screen.getByTestId("thinking-state-timer").getAttribute("aria-hidden")).toBe("true");

    const listItems = screen.getAllByRole("listitem");
    expect(listItems).toHaveLength(DEMO_STEPS.length);
    expect(listItems[4]?.getAttribute("aria-current")).toBe("step");
    expect(listItems[0]?.getAttribute("aria-current")).toBeNull();

    const toggle = screen.getByRole("button", { name: "Show 3 more sources" });
    toggle.focus();
    expect(document.activeElement).toBe(toggle);
    fireEvent.click(toggle);
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-label")).toBe("Show fewer sources");
    expect(screen.getByText("Team availability")).toBeTruthy();

    fireEvent.click(screen.getByText("#team-offsite"));
    expect(onSourceClick).toHaveBeenCalledTimes(1);
    expect(onSourceClick.mock.calls[0]?.[0]?.id).toBe("s1");

    fireEvent.click(toggle);
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Team availability")).toBeNull();
  });

  it("does not infer done between steps, preserves timer on resume, and avoids floor/round jumps (H2, M8, M9)", () => {
    vi.useFakeTimers();
    const start = Date.now();
    const { rerender, unmount } = render(
      <ThinkingState
        collapseOnDone
        startedAt={start}
        steps={[{ id: "s1", label: "Searching workspace", status: "active" }]}
      />,
    );

    const root = screen.getByTestId("thinking-state");
    expect(screen.getByTestId("thinking-state-timer").textContent).toBe("0s");

    act(() => {
      vi.advanceTimersByTime(4600);
    });
    expect(screen.getByTestId("thinking-state-timer").textContent).toBe("4s");

    rerender(
      <ThinkingState
        collapseOnDone
        startedAt={start}
        steps={[{ id: "s1", label: "Searched workspace", status: "done" }]}
      />,
    );
    expect(root.getAttribute("data-status")).toBe("thinking");
    expect(root.getAttribute("data-open")).toBe("true");

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    rerender(
      <ThinkingState
        collapseOnDone
        startedAt={start}
        steps={[
          { id: "s1", label: "Searched workspace", status: "done" },
          { id: "s2", label: "Drafting summary", status: "active" },
        ]}
      />,
    );
    expect(screen.getByTestId("thinking-state-timer").textContent).toBe("5s");

    rerender(
      <ThinkingState
        status="done"
        collapseOnDone
        startedAt={start}
        doneLabel={(s) => `Thought for ${formatThinkingElapsed(s)}`}
        steps={[
          { id: "s1", label: "Searched workspace", status: "done" },
          { id: "s2", label: "Drafted summary", status: "done" },
        ]}
      />,
    );
    expect(screen.getByRole("status").textContent).toBe("Thought for 5s");
    expect(screen.getByRole("button").textContent).toContain("Thought for 5s");
    expect(root.getAttribute("data-open")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByRole("status").textContent).toBe("Thought for 5s");

    unmount();
  });

  it("isolates live timer ticks from step tree re-renders (M8)", () => {
    vi.useFakeTimers();
    const iconRenderSpy = vi.fn();
    function CountingIcon() {
      iconRenderSpy();
      return <span data-testid="custom-icon">*</span>;
    }
    const steps: ThinkingStep[] = [
      { id: "s1", label: "Analyzing", status: "active", icon: <CountingIcon /> },
    ];

    render(<ThinkingState status="thinking" steps={steps} />);
    const initialRenders = iconRenderSpy.mock.calls.length;

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId("thinking-state-timer").textContent).toBe("5s");
    expect(iconRenderSpy.mock.calls.length).toBe(initialRenders);
  });

  it("never invents a duration for a run mounted already done without durationMs, and supports ISO startedAt & durationMs (H3)", () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { rerender } = render(
      <ThinkingState
        status="done"
        startedAt={twoHoursAgo}
        steps={[{ id: "s1", label: "Done step", status: "done" }]}
      />,
    );
    expect(screen.queryByTestId("thinking-state-timer")).toBeNull();

    rerender(
      <ThinkingState
        status="done"
        durationMs={12_800}
        steps={[{ id: "s1", label: "Done step", status: "done" }]}
      />,
    );
    expect(screen.getByTestId("thinking-state-timer").textContent).toBe("12s");
    expect(formatThinkingElapsed(90_000)).toBe("1d 1h");
  });

  it("deduplicates duplicate source ids, handles maxVisibleSources={NaN}, empty steps, and controlled open + collapseOnDone (M7 & Low)", () => {
    const warnSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onOpenChange = vi.fn();
    const dupSteps: ThinkingStep[] = [
      {
        id: "s1",
        kind: "search",
        label: "Searched",
        status: "done",
        sources: [DEMO_SOURCES[0]!, DEMO_SOURCES[0]!, DEMO_SOURCES[1]!],
      },
      {
        id: "s2",
        kind: "search",
        label: "Searched again",
        status: "active",
        sources: [DEMO_SOURCES[0]!, DEMO_SOURCES[2]!],
      },
    ];

    const { rerender } = render(
      <ThinkingState
        status="thinking"
        variant="panel"
        open={true}
        onOpenChange={onOpenChange}
        collapseOnDone
        maxVisibleSources={Number.NaN}
        steps={dupSteps}
      />,
    );

    expect(warnSpy).not.toHaveBeenCalled();
    expect(screen.getAllByText("#team-offsite")).toHaveLength(2);

    rerender(
      <ThinkingState
        status="done"
        variant="panel"
        open={true}
        onOpenChange={onOpenChange}
        collapseOnDone
        steps={dupSteps.map((s) => ({ ...s, status: "done" }))}
      />,
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);

    rerender(<ThinkingState status="thinking" steps={[]} />);
    expect(screen.queryByRole("button")).toBeNull();

    warnSpy.mockRestore();
  });

  it("renders SourceBadge and SourceStack cleanly with accessible summary", () => {
    const { container } = render(
      <div>
        <SourceBadge provider="slack" />
        <SourceBadge provider="store1" />
        <SourceStack sources={DEMO_SOURCES} max={4} />
      </div>,
    );
    expect(container.querySelector('[data-source-provider="slack"] img')).toBeTruthy();
    expect(container.querySelector('[data-source-provider="store1"] svg')).toBeTruthy();
    expect(screen.getByText("Sources: Slack, X, Notion, Wikipedia and 3 more")).toBeTruthy();
  });
});

import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import type { Message } from "@/lib/api";
import { ChatTurnRail, stripMarkdownPreview } from "./ChatTurnRail";

const msg = (id: string, kind: "task" | "agent" | "chat", body: Record<string, unknown>, task_id?: string): Message => ({
  message_id: id,
  space_id: "s1",
  author: kind === "agent" ? "agent" : "ana",
  kind,
  body,
  created_at: "2026-12-25T13:00:00Z",
  task_id: task_id ?? null,
});

describe("ChatTurnRail", () => {
  it("strips markdown syntax without mangling numeric ranges, negatives, or inequalities (M10)", () => {
    expect(stripMarkdownPreview("**Pricing** up 3-5%, churn -5%, and ROE >10% for `foo_bar`.")).toBe(
      "Pricing up 3-5%, churn -5%, and ROE >10% for foo_bar.",
    );
    expect(stripMarkdownPreview("> Quote line\n- Bullet *item* with _emphasis_ and ~~old~~")).toBe(
      "Quote line Bullet item with emphasis and old",
    );
  });

  it("stays hidden for <2 turns, uses roving tabindex + arrows, live-updates hovered preview, and jumps on click", () => {
    const feedRef = createRef<HTMLElement>();
    const onSelect = vi.fn();

    const { rerender } = render(
      <ChatTurnRail
        messages={[msg("m1", "task", { prompt: "Only one turn" }, "t1")]}
        drafts={{}}
        people={[]}
        feedRef={feedRef}
        onSelectTurn={onSelect}
      />,
    );
    expect(screen.queryByTestId("conclave-turn-rail")).toBeNull();

    const msgs: Message[] = [
      msg("m1", "task", { prompt: "Summarize key financial highlights" }, "t1"),
      msg("m2", "agent", { text: "**EBITDA** rose 3-5% to $212M with leverage stepping down to 3.50x." }, "t1"),
      msg("m3", "task", { prompt: "Commit and push and then redeploy the latest" }, "t2"),
    ];

    rerender(
      <ChatTurnRail
        messages={msgs}
        drafts={{
          t2: {
            task_id: "t2",
            role: "lead",
            text: "Streaming answer >10% complete",
            thinking: "",
            activities: [],
            steers: [],
            seq: 1,
            updatedAt: Date.now(),
          },
        }}
        people={[]}
        feedRef={feedRef}
        onSelectTurn={onSelect}
      />,
    );

    const rail = screen.getByTestId("conclave-turn-rail");
    const buttons = rail.querySelectorAll("button");
    expect(buttons).toHaveLength(2);
    // Roving tabindex: only one tick is a Tab stop (M9)
    const tabStops = Array.from(buttons).filter((b) => b.tabIndex === 0);
    expect(tabStops).toHaveLength(1);

    fireEvent.mouseEnter(buttons[1]!);
    const preview = screen.getByTestId("conclave-turn-rail-preview");
    expect(preview.textContent).toContain("Commit and push and then redeploy the latest");
    expect(preview.textContent).toContain("Streaming answer >10% complete");

    // ArrowUp moves focus to the previous turn tick
    buttons[1]!.focus();
    fireEvent.keyDown(buttons[1]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(buttons[0]);

    fireEvent.click(buttons[0]!);
    expect(onSelect).toHaveBeenCalledWith("m1");
  });
});

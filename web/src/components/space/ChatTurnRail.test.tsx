import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import type { Message } from "@/lib/api";
import { ChatTurnRail } from "./ChatTurnRail";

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
  it("stays hidden when fewer than 2 turns exist, and shows hover previews + jumps on click for multi-turn chats", () => {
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
      msg("m2", "agent", { text: "**EBITDA** rose to $212M with leverage stepping down to 3.50x." }, "t1"),
      msg("m3", "task", { prompt: "Commit and push and then redeploy the latest" }, "t2"),
      msg("m4", "agent", { text: "Committed, rebased cleanly onto origin/main, verified, pushed, and redeployed." }, "t2"),
    ];

    rerender(
      <ChatTurnRail messages={msgs} drafts={{}} people={[]} feedRef={feedRef} onSelectTurn={onSelect} />,
    );

    const rail = screen.getByTestId("conclave-turn-rail");
    const buttons = rail.querySelectorAll("button");
    expect(buttons).toHaveLength(2);

    fireEvent.mouseEnter(buttons[1]!);
    const preview = screen.getByTestId("conclave-turn-rail-preview");
    expect(preview.textContent).toContain("Commit and push and then redeploy the latest");
    expect(preview.textContent).toContain("Committed, rebased cleanly onto origin/main");

    fireEvent.click(buttons[0]!);
    expect(onSelect).toHaveBeenCalledWith("m1");
  });
});

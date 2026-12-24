import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "@/App";
import { api, clearClientCaches, signInAs } from "@/lib/api";
import * as notificationsMod from "@/lib/notifications";
import { searchApi, type SearchResponse } from "@/lib/search";

function makeSearchResponse(ids: string[], next: string | null = null): SearchResponse {
  return {
    groups: [
      {
        kind: "file",
        label: "Files",
        items: ids.map((id) => ({
          kind: "file",
          id,
          title: `Credit Memo ${id}`,
          snippet: "Leverage covenant 4.5x",
          space_id: "sp_1",
          space_name: "Deal Room",
          href: `/spaces/sp_1/artifacts/${id}`,
          at: "2026-01-10T10:00:00Z",
        })),
        next,
        more_by_date: false,
      },
    ],
    filters: [],
    problems: [],
    incomplete: false,
  };
}

describe("SearchView & CommandPalette stability across App renders (A67)", () => {
  let liveCb: ((u: notificationsMod.MeLiveUpdate) => void) | null = null;

  beforeEach(() => {
    vi.restoreAllMocks();
    clearClientCaches();
    signInAs("alice");
    liveCb = null;

    vi.spyOn(api, "authConfig").mockResolvedValue({ mode: "dev" } as any);
    vi.spyOn(api, "me").mockResolvedValue({
      principal_id: "alice",
      display_name: "Alice",
      roles: [],
    } as any);
    vi.spyOn(api, "spaces").mockResolvedValue([
      { space_id: "sp_1", name: "Deal Room", kind: "private", member: true } as any,
    ]);
    vi.spyOn(api, "models").mockResolvedValue({ models: [], default_model: "" } as any);
    vi.spyOn(api, "approvals").mockResolvedValue([]);
    vi.spyOn(api, "inbox").mockResolvedValue({ approvals: [], alerts: [], finished: [], mentions: [] });
    vi.spyOn(notificationsMod, "liveMe").mockImplementation((cb) => {
      liveCb = cb;
      return { close: vi.fn(), reconnect: vi.fn() };
    });
    vi.spyOn(notificationsMod.notificationsApi, "unread").mockResolvedValue({
      rooms: [],
      notifications: 0,
      cap: 100,
    });
    vi.spyOn(notificationsMod.notificationsApi, "list").mockResolvedValue({ items: [], next: null });
    vi.spyOn(searchApi, "suggestPeople").mockResolvedValue([]);
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
    signInAs(null);
  });

  it("does not re-run SearchView search or drop Load more results when App re-renders on unread events", async () => {
    window.history.replaceState(null, "", "/search");

    const searchSpy = vi
      .spyOn(searchApi, "search")
      .mockResolvedValueOnce(makeSearchResponse(["art_1"], "cursor_2"))
      .mockResolvedValueOnce(makeSearchResponse(["art_2"], null))
      .mockResolvedValue(makeSearchResponse(["art_1"], "cursor_2"));

    render(<App />);

    const input = await screen.findByLabelText("Search query");
    fireEvent.change(input, { target: { value: "covenant" } });

    await screen.findByText(/Credit Memo art_1/i);
    expect(searchSpy).toHaveBeenCalledTimes(1);

    // Load more results
    const loadMoreBtn = await screen.findByRole("button", { name: /Load more/i });
    fireEvent.click(loadMoreBtn);
    await screen.findByText(/Credit Memo art_2/i);
    expect(searchSpy).toHaveBeenCalledTimes(2);

    // Fire several live unread updates that re-render App
    for (let i = 1; i <= 3; i++) {
      await act(async () => {
        liveCb?.({ type: "changed", unread: { rooms: [], notifications: i, cap: 100 } });
        await new Promise((r) => setTimeout(r, 230));
      });
    }

    expect(searchSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/Credit Memo art_2/i)).toBeTruthy();
  });

  it("does not re-run CommandPalette search when App re-renders on unread events", async () => {
    window.history.replaceState(null, "", "/inbox");

    const searchSpy = vi
      .spyOn(searchApi, "search")
      .mockResolvedValue(makeSearchResponse(["art_9"], null));

    render(<App />);

    await waitFor(() => expect(liveCb).not.toBeNull());

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const cmdInput = await screen.findByLabelText(/Search messages, files, notes, skills, and commands/i);
    fireEvent.change(cmdInput, { target: { value: "leverage" } });

    await waitFor(() => expect(searchSpy).toHaveBeenCalledTimes(1));

    // Fire several live unread updates that re-render App
    for (let i = 1; i <= 3; i++) {
      await act(async () => {
        liveCb?.({ type: "changed", unread: { rooms: [], notifications: i, cap: 100 } });
        await new Promise((r) => setTimeout(r, 200));
      });
    }

    expect(searchSpy).toHaveBeenCalledTimes(1);
  });
});

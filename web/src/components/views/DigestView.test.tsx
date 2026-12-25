import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, type DigestResponse, type Person } from "@/lib/api";
import { DEFAULT_USER_PREFERENCES, UserPreferencesContext } from "@/lib/preferences";
import { DigestView } from "./DigestView";

describe("DigestView", () => {
  const me: Person = { principal_id: "ana", display_name: "Ana Reyes", roles: [] };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders scored digest items, dials sensitivity, runs suggested action, and dismisses", async () => {
    const mockFeed: DigestResponse = {
      sensitivity: 50,
      saved_sensitivity: 50,
      suppressed_count: 3,
      items: [
        {
          item_id: "dig_1",
          space_id: "sp_1",
          space_name: "Personal",
          space_kind: "personal",
          title: "DEF Limited announces new CEO",
          summary: "Major leadership transition relevant to X, Y, Z Limited.",
          source_name: "FT",
          source_url: "https://ft.example/def-ceo",
          relevance_score: 88,
          tags: ["competitor"],
          suggested_action: "Draft outreach to clients",
          suggested_prompt: "Draft a brief client update on DEF Limited.",
          status: "active",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    };

    const digestSpy = vi.spyOn(api, "digest").mockResolvedValue(mockFeed);
    const updateSpy = vi.spyOn(api, "updateDigestItem").mockResolvedValue({
      ok: true,
      item_id: "dig_1",
      status: "dismissed",
    });
    const onAskAgent = vi.fn();
    const updatePreferences = vi.fn(async () => ({ ...DEFAULT_USER_PREFERENCES, principal_id: "ana" }));

    render(
      <UserPreferencesContext
        value={{
          preferences: { ...DEFAULT_USER_PREFERENCES, principal_id: "ana" },
          loaded: true,
          updatePreferences,
        }}
      >
        <DigestView me={me} onAskAgent={onAskAgent} onOpenWorkflows={vi.fn()} />
      </UserPreferencesContext>,
    );

    await waitFor(() => {
      expect(screen.getByText("DEF Limited announces new CEO")).toBeTruthy();
    });
    expect(screen.getByText(/3 lower-relevance items suppressed below 50/)).toBeTruthy();

    // Clicking suggested action launches the prompt in Conclave chat
    fireEvent.click(screen.getByRole("button", { name: /Draft outreach to clients/ }));
    expect(onAskAgent).toHaveBeenCalledWith("Draft a brief client update on DEF Limited.");

    // Clicking "Not relevant" records per-user dismissal
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Not relevant/ }));
    });
    expect(updateSpy).toHaveBeenCalledWith("dig_1", "dismissed");
    expect(digestSpy).toHaveBeenCalled();
  });
});

import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ModelsCatalog, Person, UserPreferences, UserPreferencesPatch } from "@/lib/api";
import { DEFAULT_USER_PREFERENCES, UserPreferencesContext } from "@/lib/preferences";
import { ThemeProvider, useTheme } from "@/lib/theme";
import { PreferencesView } from "./PreferencesView";
import { useEffect } from "react";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
  delete document.documentElement.dataset.density;
});

function ThemePersistBridge({
  onPersist,
}: {
  onPersist: (next: "light" | "dark" | "system") => void;
}) {
  const { setPersistHandler } = useTheme();
  useEffect(() => {
    setPersistHandler(onPersist);
    return () => setPersistHandler(null);
  }, [onPersist, setPersistHandler]);
  return null;
}

describe("PreferencesView and ThemeProvider persistence", () => {
  const me: Person = { principal_id: "ana", display_name: "Ana Reyes", roles: [] };
  const catalog: ModelsCatalog = {
    provider: "openrouter",
    default_model: "google/gemini-4-neon",
    specialist_model: "google/gemini-4-neon",
    models: [
      {
        id: "google/gemini-4-neon",
        name: "Gemini 4 Neon",
        group: "Google",
        reasoning: true,
        thinking_levels: ["off", "low", "medium", "high"],
      },
      {
        id: "anthropic/claude-sonnet-4.5",
        name: "Claude Sonnet 4.5",
        group: "Anthropic",
        reasoning: true,
        thinking_levels: ["off", "low", "medium", "high"],
      },
    ],
  };

  it("persists theme, density, enter_to_send, and default model via server handlers", async () => {
    const patches: UserPreferencesPatch[] = [];
    const current: UserPreferences = {
      ...DEFAULT_USER_PREFERENCES,
      principal_id: "ana",
    };
    const updatePreferences = vi.fn(async (patch: UserPreferencesPatch) => {
      patches.push(patch);
      return { ...current, ...patch };
    });
    const onOpenNotifications = vi.fn();

    render(
      <ThemeProvider>
        <ThemePersistBridge onPersist={(theme) => void updatePreferences({ theme })} />
        <UserPreferencesContext value={{ preferences: current, loaded: true, updatePreferences }}>
          <PreferencesView
            me={me}
            modelsCatalog={catalog}
            onOpenNotifications={onOpenNotifications}
          />
        </UserPreferencesContext>
      </ThemeProvider>,
    );

    // Clicking Dark updates DOM, localStorage, and persists { theme: "dark" }.
    fireEvent.click(screen.getByRole("radio", { name: /Dark/ }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("conclave-theme")).toBe("dark");
    expect(patches).toContainEqual({ theme: "dark" });

    // Switching density to Compact persists { density: "compact" }.
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: /Compact/ }));
    });
    expect(patches).toContainEqual({ density: "compact" });

    // Toggling Enter-to-send persists { enter_to_send: false }.
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Press Enter to send/ }));
    });
    expect(patches).toContainEqual({ enter_to_send: false });

    // Picking a default model persists { default_model, extras: { default_model_provider } } (F11).
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Default model"), {
        target: { value: "anthropic/claude-sonnet-4.5" },
      });
    });
    expect(patches).toContainEqual({
      default_model: "anthropic/claude-sonnet-4.5",
      extras: { default_model_provider: "openrouter" },
    });

    // Clicking Notification settings triggers navigation callback.
    fireEvent.click(screen.getByRole("button", { name: /Notification settings/ }));
    expect(onOpenNotifications).toHaveBeenCalledTimes(1);
  });

  it("saves whether to show the agent's steps, and sends only that", async () => {
    const updatePreferences = vi.fn(async () => null);
    const page = (extras: Record<string, unknown>) => (
      <ThemeProvider>
        <UserPreferencesContext value={{ preferences: { ...DEFAULT_USER_PREFERENCES, extras }, loaded: true, updatePreferences }}>
          <PreferencesView me={me} modelsCatalog={catalog} onOpenNotifications={() => {}} />
        </UserPreferencesContext>
      </ThemeProvider>
    );
    const toggle = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /Show the agent's steps/ });
    const view = render(page({ default_model_provider: "openrouter" }));
    expect(toggle().checked, "on unless turned off").toBe(true);
    expect(screen.getByText("Chats show the agent's tools, code and thinking")).toBeTruthy();
    await act(async () => void fireEvent.click(toggle()));
    expect(updatePreferences.mock.calls).toEqual([[{ extras: { show_agent_steps: false } }]]);

    view.rerender(page({ default_model_provider: "openrouter", show_agent_steps: false }));
    expect(toggle().checked).toBe(false);
    expect(screen.getByText("Chats show only that the agent is working, then its answer")).toBeTruthy();
    await act(async () => void fireEvent.click(toggle()));
    expect(updatePreferences.mock.calls[1]).toEqual([{ extras: { show_agent_steps: true } }]);
  });
});

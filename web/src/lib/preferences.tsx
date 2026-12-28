import { createContext, useContext } from "react";

import type { UserPreferences, UserPreferencesPatch } from "./api";

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  principal_id: "",
  theme: "light",
  density: "comfortable",
  enter_to_send: true,
  default_model: "",
  default_thinking: "",
  extras: {},
  updated_at: null,
};

export type UserPreferencesContextValue = {
  preferences: UserPreferences;
  loaded: boolean;
  updatePreferences: (patch: UserPreferencesPatch) => Promise<UserPreferences | null>;
};

export const UserPreferencesContext = createContext<UserPreferencesContextValue>({
  preferences: DEFAULT_USER_PREFERENCES,
  loaded: false,
  updatePreferences: async () => null,
});

export function useUserPreferences(): UserPreferencesContextValue {
  return useContext(UserPreferencesContext);
}

/** Whether this person wants to see the agent's steps, code and thinking in a chat. They do unless they said otherwise. */
export function useShowAgentSteps(): boolean {
  return useUserPreferences().preferences.extras?.show_agent_steps !== false;
}

const stepsKey = (principalId: string) => `conclave-show-agent-steps:${principalId}`;

/** Keep this person's choice in the browser, so the next load doesn't show steps until the server has answered. */
export function rememberShowAgentSteps(principalId: string, extras: UserPreferences["extras"]): void {
  try {
    if (extras?.show_agent_steps === false) localStorage.setItem(stepsKey(principalId), "false");
    else localStorage.removeItem(stepsKey(principalId));
  } catch {
    /* storage is off: the server's answer still comes */
  }
}

/** The preferences to use for this person until the server has answered. */
export function preferencesBeforeLoad(principalId: string): UserPreferences {
  let quiet = false;
  try {
    quiet = localStorage.getItem(stepsKey(principalId)) === "false";
  } catch {
    /* as above */
  }
  return {
    ...DEFAULT_USER_PREFERENCES,
    principal_id: principalId,
    extras: quiet ? { show_agent_steps: false } : {},
  };
}

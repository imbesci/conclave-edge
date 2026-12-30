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

/** Whether answers show source numbers and the list of sources. They do unless this person turned them off. */
/** The page this person starts on, unless they opened a link. */
export const startsOnBoard = (preferences: UserPreferences): boolean => preferences.extras?.start_page !== "chat";

export function useShowCitations(): boolean {
  return useUserPreferences().preferences.extras?.show_citations !== false;
}

/** What changes how a chat looks, so it must be known before the server has answered. All of these are on by default. */
const CHAT_CHOICES = {
  show_agent_steps: "conclave-show-agent-steps",
  show_citations: "conclave-show-citations",
} as const;
const CHOICES = Object.entries(CHAT_CHOICES) as [keyof typeof CHAT_CHOICES, string][];

/** Keep this person's choices in the browser, so the next load doesn't show what they turned off until the server has answered. */
export function rememberChatChoices(principalId: string, extras: UserPreferences["extras"]): void {
  try {
    for (const [choice, key] of CHOICES) {
      if (extras?.[choice] === false) localStorage.setItem(`${key}:${principalId}`, "false");
      else localStorage.removeItem(`${key}:${principalId}`);
    }
  } catch {
    /* storage is off: the server's answer still comes */
  }
}

/** The preferences to use for this person until the server has answered. */
export function preferencesBeforeLoad(principalId: string): UserPreferences {
  const extras: Record<string, boolean> = {};
  try {
    for (const [choice, key] of CHOICES) {
      if (localStorage.getItem(`${key}:${principalId}`) === "false") extras[choice] = false;
    }
  } catch {
    /* as above */
  }
  return {
    ...DEFAULT_USER_PREFERENCES,
    principal_id: principalId,
    extras,
  };
}

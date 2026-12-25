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

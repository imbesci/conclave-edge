import { enc, req } from "@/lib/http/request";
import { models } from "../cache/models";
import type { InboxData } from "../types/inbox";
import type { Person, UserPreferences, UserPreferencesPatch } from "../types/people";

export const sessionCalls = {
  authConfig: () => req<{ mode: "dev" | "alb" | "entra" }>("GET", "/api/auth/config"),
  me: () => req<Person>("GET", "/api/me"),
  preferences: () => req<UserPreferences>("GET", "/api/preferences"),
  updatePreferences: (patch: UserPreferencesPatch) =>
    req<UserPreferences>("PATCH", "/api/preferences", patch),
  peopleById: (ids: string[]) => req<Person[]>("GET", `/api/people?ids=${enc(ids.join(","))}`),
  people: (q = "") => req<Person[]>("GET", `/api/people?q=${enc(q)}`),
  inbox: () => req<InboxData>("GET", "/api/inbox"),
  models,
  agentModes: () => req<{ id: string; label: string; instructions: string }[]>("GET", "/api/agent-modes"),
};

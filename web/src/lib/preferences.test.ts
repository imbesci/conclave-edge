import { beforeEach, expect, it } from "vitest";

import { preferencesBeforeLoad, rememberShowAgentSteps } from "./preferences";

beforeEach(() => localStorage.clear());

it("starts a page load without steps for the person who turned them off, and for nobody else", () => {
  rememberShowAgentSteps("ana", { show_agent_steps: false });
  expect(preferencesBeforeLoad("ana").extras).toEqual({ show_agent_steps: false });
  expect(preferencesBeforeLoad("ben").extras).toEqual({});

  rememberShowAgentSteps("ana", { show_agent_steps: true });
  expect(preferencesBeforeLoad("ana").extras).toEqual({});
});

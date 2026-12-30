import { beforeEach, expect, it } from "vitest";

import { preferencesBeforeLoad, rememberChatChoices } from "./preferences";

beforeEach(() => localStorage.clear());

it("starts a page load without steps for the person who turned them off, and for nobody else", () => {
  rememberChatChoices("ana", { show_agent_steps: false });
  expect(preferencesBeforeLoad("ana").extras).toEqual({ show_agent_steps: false });
  expect(preferencesBeforeLoad("ben").extras).toEqual({});

  rememberChatChoices("ana", { show_agent_steps: true });
  expect(preferencesBeforeLoad("ana").extras).toEqual({});
});

it("remembers that a person turned sources off, apart from their other choices", () => {
  rememberChatChoices("ana", { show_citations: false });
  expect(preferencesBeforeLoad("ana").extras).toEqual({ show_citations: false });
  rememberChatChoices("ana", {});
  expect(preferencesBeforeLoad("ana").extras).toEqual({});
});

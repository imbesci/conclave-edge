import { expect, it } from "vitest";

import { elapsedWords, phaseWords } from "./run-steps";

it("says how long in words that stay short", () => {
  expect([42, 185, 3725].map(elapsedWords)).toEqual(["42s", "3m 05s", "1h 02m"]);
});

it("says what the agent is at", () => {
  expect(phaseWords(undefined)).toBe("Working");
  expect(phaseWords({ phase: "activity" }, 60)).toBe("Working");
  expect(phaseWords({ phase: "thinking" })).toBe("Reasoning");
  expect(phaseWords({ phase: "thinking" }, 8)).toBe("Preparing the next step");
  expect(phaseWords({ phase: "writing", writing: { tool: "sandbox.python", lines: 1 } })).toBe("Writing code");
  expect(phaseWords({ phase: "writing", writing: { tool: "sandbox.python", lines: 18, chars: 740 } })).toBe(
    "Writing code · 18 lines · 740 chars",
  );
  expect(phaseWords({ phase: "writing", writing: { tool: "sandbox.python", lines: 42, chars: 2560 } })).toBe(
    "Writing code · 42 lines · 2.5 KB",
  );
  expect(phaseWords({ phase: "writing", writing: { tool: "docs.search", lines: 0 } })).toBe("Preparing the next step");
});

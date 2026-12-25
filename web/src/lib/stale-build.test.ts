import { beforeEach, expect, it, vi } from "vitest";

import { reloadForNewBuild } from "./stale-build";
import { registerUnsavedSource } from "./unsaved-guard";

beforeEach(() => sessionStorage.clear());

it("reloads once, and does not loop when the reload didn't help", () => {
  const reload = vi.fn();
  expect(reloadForNewBuild(reload)).toBe("reloaded");
  expect(reloadForNewBuild(reload)).toBe("gave up");
  expect(reload).toHaveBeenCalledTimes(1);
});

it("leaves unsaved work alone", () => {
  const done = registerUnsavedSource(() => "Unsaved edits");
  const reload = vi.fn();
  expect(reloadForNewBuild(reload)).toBe("asked");
  expect(reload).not.toHaveBeenCalled();
  done();
});

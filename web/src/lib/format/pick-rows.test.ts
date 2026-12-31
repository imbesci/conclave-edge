import { expect, it } from "vitest";

import { pickRows } from "./pick-rows";

const list = [1, 2, 3, 4, 5, 6, 7];

it("keeps the first few and anything that needs to stay in sight", () => {
  expect(pickRows(list, 3, () => false)).toEqual([1, 2, 3]);
  expect(pickRows(list, 3, (n) => n === 6 || n === 2)).toEqual([1, 2, 3, 6]);
});

it("doesn't hide a single row behind a button", () => {
  expect(pickRows(list, 6, () => false)).toEqual(list);
});

import { expect, it } from "vitest";

import { fmtNum } from "./DiffFigures";

it("keeps the digits of a rate, so a change can be seen", () => {
  expect([0.045, 0.05, -0.00125, 4.255, 0.1 + 0.2, 12, 0, 1234.567].map(fmtNum)).toEqual([
    "0.045",
    "0.05",
    "-0.00125",
    "4.255",
    "0.3",
    "12",
    "0",
    "1,234.57",
  ]);
});

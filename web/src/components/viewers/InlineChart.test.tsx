import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { InlineChart } from "./InlineChart";

it("shows the stored figures in the data table, not rounded ones", () => {
  render(
    <InlineChart
      spec={{
        type: "bar",
        title: "Rates",
        xKey: "year",
        series: [{ key: "rate", label: "Rate" }],
        data: [
          { year: "2024", rate: 0.0345 },
          { year: "2025", rate: 0.004 },
          { year: "2026", rate: -1234.5678 },
          { year: "2027", rate: 0.1 + 0.2 },
        ],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Data/ }));
  const cells = [...document.querySelectorAll("td.num")].map((c) => c.textContent);
  expect(cells).toEqual(["0.0345", "0.004", "−1,234.5678", "0.3"]);
});

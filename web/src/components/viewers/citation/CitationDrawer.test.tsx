import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, clearClientCaches } from "@/lib/api";
import { CitationDrawer } from "./CitationDrawer";
import { extractCiteContextFromButton } from "../markdown/extract-cite-context-from-button";

const TRANSCRIPT = `============================================================
NORTHWIND LOGISTICS (NWLG) — Q4 2026 EARNINGS CALL TRANSCRIPT EXCERPT
Date: December 17, 2026 | 8:30 AM EST
============================================================

David Chen (CEO): Q1 2027 contract renewals are tracking nicely at +3.5% to +4.5% pricing across core lanes.
We have captured $9.5M of cold-chain synergies to date against our $15M full-year target, and we guide cold-chain margins to 18.0% to 18.5%.
Marcus Vance (CFO): Capex drops from $92M to $58M as ERP integration concludes.`;

describe("the statement a source number stands behind", () => {
  it("extracts only the cited sentence, mid-sentence continuations, and table headers (M5)", () => {
    const host = document.createElement("div");
    host.innerHTML = `<p>Revenue grew 12% <button class="md-ref">1</button>. EBITDA margin reached 35% <button class="md-ref">2</button>.</p>`;
    const btns = host.querySelectorAll<HTMLElement>("button.md-ref");
    expect(extractCiteContextFromButton(btns[1]!)).toBe("EBITDA margin reached 35%");

    host.innerHTML = `<p>According to the latest 10-K filing <button class="md-ref">1</button>, revenue rose 12% to $4.2B. Unrelated sentence.</p>`;
    const midBtn = host.querySelector<HTMLElement>("button.md-ref")!;
    const midCtx = extractCiteContextFromButton(midBtn)!;
    expect(midCtx).toContain("According to the latest 10-K filing");
    expect(midCtx).toContain("revenue rose 12% to $4.2B.");
    expect(midCtx).not.toContain("Unrelated sentence");

    host.innerHTML = `<table><thead><tr><th>Issuer</th><th>2026E Revenue</th></tr></thead><tbody><tr><td>Northwind</td><td>$4.2B <button class="md-ref">1</button></td></tr></tbody></table>`;
    const tdBtn = host.querySelector<HTMLElement>("button.md-ref")!;
    const tdCtx = extractCiteContextFromButton(tdBtn)!;
    expect(tdCtx).toContain("Northwind");
    expect(tdCtx).toContain("2026E Revenue");
    expect(tdCtx).toContain("$4.2B");

    host.innerHTML = `<table><thead><tr><th>Metric</th><th>Value</th><th>Source</th></tr></thead><tbody><tr><td>Net leverage</td><td>4.1x</td><td><button class="md-ref">1</button></td></tr></tbody></table>`;
    expect(extractCiteContextFromButton(host.querySelector<HTMLElement>("button.md-ref")!)).toContain(
      "Net leverage · 4.1x",
    );
  });
});

describe("the source panel", () => {
  beforeEach(() => clearClientCaches());

  it("marks the cited sentence, steps through the other passages, and opens the file at the same place", async () => {
    const spy = vi.spyOn(api, "citation").mockImplementation(async ({ object_ref }) => ({
      server: "room_files",
      object_ref,
      kind: "passage",
      title: "northwind_call.pdf",
      verified_live: true,
      space_id: "sp",
      task_id: "t",
      root_task_id: "t",
      read_at: "2026-12-25T13:01:00Z",
      space_name: "Credit review",
      epoch: 1,
      related_artifacts: [],
      evidence: object_ref.endsWith("#1")
        ? { text: TRANSCRIPT, page: 2 }
        : { text: "Safe harbor statement.", page: 1 },
    }));
    const s0 = { server: "room_files", object_ref: "art_1#0", title: "northwind_call.pdf" };
    const s1 = { server: "room_files", object_ref: "art_1#1", title: "northwind_call.pdf" };
    const onOpenArtifact = vi.fn();
    const { container } = render(
      <CitationDrawer
        target={{
          source: s1,
          allSources: [s0, s1],
          label: "northwind_call.pdf",
          artifactId: "art_1",
          claimContext: "Q1 2027 contract renewals are pricing up 3.5–4.5%.",
        }}
        onClose={() => {}}
        onOpenArtifact={onOpenArtifact}
      />,
    );
    await waitFor(() =>
      expect(container.querySelector("mark")?.textContent).toContain("Q1 2027 contract renewals"),
    );
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Passage 2 of 2/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open file" }));
    expect(onOpenArtifact).toHaveBeenCalledWith(
      "art_1",
      expect.objectContaining({
        page: 2,
        ord: 1,
        highlight: expect.stringContaining("Q1 2027 contract renewals"),
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Previous passage" }));
    await screen.findByText("Safe harbor statement.");
    expect(container.querySelector("mark")).toBeNull();
    spy.mockRestore();
  });
});

describe("CitationDrawer warehouse totals", () => {
  const show = async (evidence: Record<string, unknown>) => {
    cleanup();
    clearClientCaches();
    vi.spyOn(api, "citation").mockResolvedValue({
      server: "store1",
      object_ref: "query:exposure:1",
      title: "Exposure",
      kind: "sql_aggregate",
      read_at: "2026-12-25T13:01:00Z",
      space_name: "Credit review",
      epoch: 1,
      related_artifacts: [],
      evidence,
    });
    render(
      <CitationDrawer
        target={{ source: { server: "store1", object_ref: "query:exposure:1", title: "Exposure" } }}
        onClose={() => undefined}
      />,
    );
    await waitFor(() => expect(document.querySelectorAll("tbody td").length).toBeGreaterThan(0));
    return [...document.querySelectorAll("tbody td")].map((c) => c.textContent);
  };

  it("shows a figure by the unit the warehouse gives, not by its name", async () => {
    const columns = [
      { key: "drawn_share", label: "Drawn share", unit: "percent" },
      { key: "exp_share", label: "Exp share", unit: "fraction" },
      { key: "leverage_share", label: "Leverage share", unit: "ratio" },
      { key: "max_share", label: "Max share" },
    ];
    expect(
      await show({
        columns,
        rows: [{ drawn_share: 23.5, exp_share: 0.25, leverage_share: 4.1, max_share: 7 }],
      }),
    ).toEqual(["23.5%", "25%", "4.1", "7"]);
  });

  it("tells older results' shares and % changes by the query, and leaves the rest as they are", async () => {
    const columns = [
      { key: "exp", label: "Exp" },
      { key: "exp_pct_change", label: "Exp % change" },
      { key: "exp_share", label: "Exp share" },
      { key: "drawn_share", label: "Drawn share" },
    ];
    const sql =
      '("exp"::numeric / nullif(sum("exp"::numeric) over (), 0)) as "exp_share", ' +
      '(("exp"::numeric / nullif("lim"::numeric, 0)) * %(rm_0)s) as "drawn_share"';
    const rows = [{ exp: 10, exp_pct_change: 0.125, exp_share: 0.25, drawn_share: 23.5 }];
    expect(await show({ columns, rows, sql })).toEqual(["10", "12.5%", "25%", "23.5"]);
  });
});

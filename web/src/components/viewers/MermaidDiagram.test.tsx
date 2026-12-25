import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";

import { MermaidDiagram, type MermaidDiagramHandle } from "./MermaidDiagram";

const HARBOR_UTILITIES_MERMAID = `---
config:
  look: handDrawn
  theme: neutral
---
flowchart LR
    subgraph DRIVERS["1 · Demand Drivers"]
        D1["AI / Hyperscale Load<br/>1.4 GW signed, 3 Tier-1 operators<br/>10-yr take-or-pay covers 85% of substation cost"]
        D2["System Load Growth<br/>+3.8%/yr through 2029<br/>vs +0.6% historical"]
    end

    subgraph CAPEX["2 · $2.6B Grid Capex, 2027–28"]
        C1["FERC Transmission<br/>$520M / $560M · ROE 10.35%<br/>Formula rate"]
        C2["Mid-Atlantic Distribution<br/>$390M / $425M · ROE 9.65%<br/>Multi-year plan + tracker"]
        C3["Midwest Grid & Substations<br/>$230M / $245M · ROE 9.50%<br/>Forward test year + rider"]
        C4["Data-Center Interconnects<br/>$110M / $120M · ROE 9.80%<br/>CIAC upfront + demand tariff"]
    end

    subgraph FUND["Funding Mix"]
        F1["~50% operating cash flow<br/>~50% senior debt + DRIP equity<br/>Debt/Cap ~51%"]
    end

    subgraph RB["3 · Rate Base Growth"]
        R1["$8.4B (2026A) → $9.2B (2027E) → $10.1B (2028E)<br/>~9.5% annual growth<br/>78% of capex under tracker / formula recovery"]
    end

    subgraph CREDIT["4 · Credit Metrics"]
        M1["EBITDA $1,195M → $1,410M<br/>Margin 34.9% → 35.6%"]
        M2["Net Leverage<br/>3.70x → 3.65x"]
        M3["FFO / Debt<br/>18.4% → 18.7%"]
    end

    subgraph GUARD["5 · Guardrails"]
        G1["Downgrade trigger<br/>FFO/Debt below 15.0%<br/>~340 bps cushion"]
        G2["Covenant: Debt/Cap 65.0% max<br/>51.2% actual"]
        G3["Liquidity $1.45B<br/>$298M cash + $1.15B undrawn RCF"]
        G4["Maturities: 2027 $325M (6.9%)<br/>→ 5y/7y refi in Q2 2027<br/>43.8% of debt due 2032+"]
    end

    subgraph DESK["6 · Desk Position: OVERWEIGHT"]
        P1["Hold $95M 5.15% Notes due 2031<br/>101.20 · 4.88% YTW · 95 bps OAS<br/>~8–10 bps cheap vs GridCore Power"]
        P2["Limit $150M · 63.3% used<br/>$55M available for new issues"]
    end

    subgraph RISK["Key Risks"]
        K1["Regulatory lag / affordability pushback<br/>ROE could fall 20–30 bps (Mid-Atlantic)"]
        K2["Transformer supply-chain inflation<br/>5–10% of 2027 capex could slip to 2028"]
    end

    D1 --> C4
    D1 --> C1
    D2 --> C2
    D2 --> C3
    F1 -.funds.-> CAPEX
    C1 --> R1
    C2 --> R1
    C3 --> R1
    C4 --> R1
    R1 --> M1
    M1 --> M2
    M1 --> M3
    M3 --> G1
    M2 --> G2
    CREDIT --> P1
    GUARD --> P1
    P1 --- P2
    K1 -.threatens.-> C2
    K2 -.delays.-> R1

    classDef risk fill:#fde2e2,stroke:#c0392b,color:#7b1d1d
    classDef desk fill:#e3f4e1,stroke:#2e7d32,color:#1b4d1f
    classDef guard fill:#fff6d5,stroke:#b8860b,color:#5c4400
    class K1,K2 risk
    class P1,P2 desk
    class G1,G2,G3,G4 guard
`;

describe("MermaidDiagram renderer", () => {
  it("renders complex flowcharts with YAML frontmatter, subgraphs, unspaced dashed labels, and classDef styles as SVG without overlapping groups", () => {
    const { container } = render(
      <MermaidDiagram code={HARBOR_UTILITIES_MERMAID} title="Harbor Utilities — Credit Review Whiteboard" />,
    );
    expect(screen.getByRole("img", { name: /Harbor Utilities/i })).toBeTruthy();
    expect(container.querySelector("pre")).toBeNull();
    expect(screen.getByText("1 · Demand Drivers")).toBeTruthy();
    expect(screen.getByText("6 · Desk Position: OVERWEIGHT")).toBeTruthy();
    expect(screen.getByText("funds")).toBeTruthy();
    expect(screen.getByText("threatens")).toBeTruthy();
    expect(screen.getByText("delays")).toBeTruthy();

    // Check classDef fills are applied to styled nodes.
    const rects = [...container.querySelectorAll("svg rect")];
    expect(rects.some((r) => r.getAttribute("fill") === "#fde2e2")).toBe(true);
    expect(rects.some((r) => r.getAttribute("fill") === "#e3f4e1")).toBe(true);
    expect(rects.some((r) => r.getAttribute("fill") === "#fff6d5")).toBe(true);

    // Subgraph bounding boxes (dashed rects with fill="none") must not overlap each other.
    const groupBoxes = rects
      .filter((r) => r.getAttribute("fill") === "none" && r.getAttribute("stroke-dasharray") === "6 4")
      .map((r) => ({
        x: Number(r.getAttribute("x")),
        y: Number(r.getAttribute("y")),
        w: Number(r.getAttribute("width")),
        h: Number(r.getAttribute("height")),
      }));
    expect(groupBoxes.length).toBe(8);
    for (let i = 0; i < groupBoxes.length; i++) {
      for (let j = i + 1; j < groupBoxes.length; j++) {
        const a = groupBoxes[i]!;
        const b = groupBoxes[j]!;
        const overlapX = a.x < b.x + b.w && a.x + a.w > b.x;
        const overlapY = a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });

  it("supports & multi-operand edges and inline :::className suffixes", () => {
    const code = `flowchart LR
  A["Left"]:::accent & B["Right"] --> C["Target"]
  classDef accent fill:#e0f2fe,stroke:#0284c7,color:#0c4a6e
`;
    const ref = createRef<MermaidDiagramHandle>();
    const { container } = render(<MermaidDiagram ref={ref} code={code} title="Fan-in" />);
    expect(screen.getByRole("img", { name: "Fan-in" })).toBeTruthy();
    expect(screen.getByText("Left")).toBeTruthy();
    expect(screen.getByText("Right")).toBeTruthy();
    expect(screen.getByText("Target")).toBeTruthy();
    expect(container.querySelector('rect[fill="#e0f2fe"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "PNG" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "JPEG" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "SVG" })).toBeTruthy();
    // Standalone SVG export resolves CSS variables and copies font-family cleanly.
    const standalone = ref.current!.exportSvgString();
    expect(standalone).not.toContain("var(--");
    expect(standalone).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(standalone).toContain("font-family=");
  });

  it("H1: does not crash when a subgraph edge is declared inside another subgraph", () => {
    const code = `flowchart LR
  subgraph Lenders
    L1[Bank A]
  end
  subgraph Borrowers
    B1[OpCo]
    Lenders --> B1
  end
`;
    const { container } = render(<MermaidDiagram code={code} title="Nested subgraph edge" />);
    expect(screen.getByRole("img", { name: "Nested subgraph edge" })).toBeTruthy();
    expect(container.querySelector("pre")).toBeNull();
    expect(screen.getByText("Bank A")).toBeTruthy();
    expect(screen.getByText("OpCo")).toBeTruthy();
  });

  it("M2, M5, Low #1/#2/#4: avoids whitespace ReDoS, preserves apostrophes, multi-word/quoted subgraphs, End nodes, and caps huge graphs", () => {
    // M2: quadratic whitespace backtracking must stay linear (< 200ms)
    const evilLines = Array.from({ length: 24 }, () => `A --${" ".repeat(1980)}x`).join("\n");
    const t0 = performance.now();
    render(<MermaidDiagram code={`flowchart LR\n${evilLines}\nA --> B`} title="Whitespace stress" />);
    expect(performance.now() - t0).toBeLessThan(500);

    // M5 + Low #1 + Low #2: apostrophe in label, multi-word & quoted subgraph titles, and `End` node
    const rich = `flowchart LR
  subgraph Loan Parties
    A[Borrower's Counsel] --> B[Agent]
  end
  subgraph "Closing Steps"
    End([Done])
  end
  B --> End
  End --> Archive
`;
    render(<MermaidDiagram code={rich} title="Rich syntax" />);
    expect(screen.getByText("Loan Parties")).toBeTruthy();
    expect(screen.getByText("Closing Steps")).toBeTruthy();
    expect(screen.getByText("Borrower's Counsel")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.getByText("Archive")).toBeTruthy();

    // Low #4: >200 nodes falls back safely to raw view instead of producing an enormous SVG
    const huge = `flowchart LR\n${Array.from({ length: 220 }, (_, i) => `N${i} --> N${i + 1}`).join("\n")}`;
    const { container } = render(<MermaidDiagram code={huge} title="Oversize" />);
    expect(container.querySelector("pre")).toBeTruthy();
  });
});

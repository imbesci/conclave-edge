import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { confirmDialog } from "@/lib/interface/confirm";
import { CodeBlock } from "../affectui/code-block";
import { NumberTicker } from "../affectui/number-ticker";
import { SegmentedControl } from "../affectui/segmented-control";
import { ThinkingLoader } from "../affectui/thinking-state/thinking-loader";
import { ToolCallCard } from "../affectui/tool-call-card/tool-call-card";
import { Modal, isExemptOutsideTarget, setEvidencePanelOpen } from "./Modal";

describe("Modal layering & affectui regressions (Opus 5.6 audit)", () => {
  it("keeps open Modal usable when confirmDialog opens above it (C2)", async () => {
    const onOpenChange = vi.fn();
    let result: boolean | null = null;
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <Modal
          open={open}
          onOpenChange={(v) => {
            onOpenChange(v);
            setOpen(v);
          }}
          title="Edit source"
        >
          <button
            type="button"
            onClick={() => {
              void confirmDialog({ title: "Remove source?", confirm: "Remove", danger: true }).then((ok) => {
                result = ok;
              });
            }}
          >
            Trigger remove
          </button>
        </Modal>
      );
    }
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "Trigger remove" });
    trigger.focus();
    fireEvent.click(trigger);
    await screen.findByRole("alertdialog", { name: "Remove source?" });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(result).toBe(true));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByText("Edit source")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("recognizes toast, evidence panel, confirm, source picker, and re-auth layers as exempt outside targets (C1/H1/H2/H3)", () => {
    for (const html of [
      '<div data-sonner-toaster="true"><button id="t">Undo</button></div>',
      '<div data-testid="evidence-panel"><button id="t">Tab</button></div>',
      '<div class="evidence-modal-layer"><button id="t">Close</button></div>',
      '<div data-testid="conclave-confirm"><button id="t">OK</button></div>',
      '<div data-testid="conclave-source-picker"><input id="t" /></div>',
      '<div data-testid="conclave-reauth-overlay"><input id="t" /></div>',
    ]) {
      const wrap = document.createElement("div");
      wrap.innerHTML = html;
      document.body.appendChild(wrap);
      expect(isExemptOutsideTarget(wrap.querySelector("#t"))).toBe(true);
      wrap.remove();
    }
    const plain = document.createElement("button");
    document.body.appendChild(plain);
    expect(isExemptOutsideTarget(plain)).toBe(false);
    plain.remove();
    expect(isExemptOutsideTarget(plain)).toBe(true);
  });

  it("keeps open Modal mounted and visible while EvidenceProvider has evidence panel open (H2)", () => {
    const onOpenChange = vi.fn();
    render(
      <Modal open onOpenChange={onOpenChange} title="Monitor">
        <input aria-label="Monitor name" defaultValue="Draft alert" />
      </Modal>,
    );
    act(() => setEvidencePanelOpen(true));
    expect(screen.getByText("Monitor")).toBeTruthy();
    expect((screen.getByLabelText("Monitor name") as HTMLInputElement).value).toBe("Draft alert");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByText("Monitor")).toBeTruthy();
    act(() => setEvidencePanelOpen(false));
  });

  it("auto-opens ToolCallCard on running -> error transition and shows waiting placeholder (M2)", () => {
    const { rerender } = render(<ToolCallCard name="sandbox.exec" status="running" args={{ code: "1+1" }} />);
    const btn = screen.getByRole("button", { name: /sandbox\.exec/i });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(screen.getByText("Waiting for result…")).toBeTruthy();
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("false");

    rerender(
      <ToolCallCard name="sandbox.exec" status="error" args={{ code: "1+1" }} error="unsupported op" />,
    );
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("unsupported op")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("sandbox.exec failed");
  });

  it("syntax-highlights CodeBlock into distinct token classes (M4)", () => {
    const { container } = render(
      <CodeBlock
        language="ts"
        code={
          '// comment\nconst n = 42;\nconst ok = true;\nexport function greet(s: string) { return "hi"; }'
        }
      />,
    );
    const colorVars = new Set(
      [...container.querySelectorAll("code span[class]")]
        .map((el) => el.className.match(/--ui-code-(\w+)/)?.[1])
        .filter(Boolean),
    );
    expect(colorVars.size).toBeGreaterThanOrEqual(5);
  });

  it("moves DOM focus on SegmentedControl arrow keys and preserves aria-live on loaders (L1/L2)", () => {
    const onChange = vi.fn();
    render(
      <>
        <SegmentedControl
          aria-label="View"
          defaultValue="a"
          onChange={onChange}
          options={[
            { value: "a", label: "Alpha" },
            { value: "b", label: "Beta" },
          ]}
        />
        <ThinkingLoader phases={["Checking"]} />
        <NumberTicker value={42} duration={0} />
      </>,
    );
    const alpha = screen.getByRole("radio", { name: "Alpha" });
    const beta = screen.getByRole("radio", { name: "Beta" });
    alpha.focus();
    fireEvent.keyDown(alpha, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("b");
    expect(document.activeElement).toBe(beta);
    expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite");
    expect(screen.getByLabelText("42").getAttribute("aria-live")).toBe("polite");
  });
});

import { fireEvent, render } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { ArtifactComment } from "@/lib/api";
import { TextReviewViewer } from "./TextReviewViewer";

const comment = (id: string, anchor: object) =>
  ({
    comment_id: id,
    status: "open",
    author: "ana",
    author_name: "Ana",
    body: "Check",
    anchor,
  }) as unknown as ArtifactComment;

const base = { selectedCommentId: null, focusAnchor: null, onRequestComment: () => {} };
const shown = (root: HTMLElement, id: string) =>
  Array.from(root.querySelectorAll(`mark[data-review-cmt="${id}"]`), (m) => m.textContent).join("|");

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

describe("TextReviewViewer", () => {
  const content = "Net **leverage** is [4.5x](https://x.example) today.\n\nIt falls to 4.0x.\n\n- one\n- two";

  it("marks a quote across bold text, a link and paragraphs, and keeps it through every redraw", () => {
    const onClick = vi.fn();
    const comments = [
      comment("c1", { kind: "text", quote: "leverage is 4.5x today.\n\nIt falls" }),
      comment("c2", { kind: "text", quote: "one two" }),
    ];
    const view = (extra: object) => (
      <TextReviewViewer
        {...base}
        mode="markdown"
        content={content}
        comments={comments}
        onClickCommentMark={onClick}
        {...extra}
      />
    );
    const { container, rerender } = render(view({}));
    expect(shown(container, "c1")).toBe("leverage| is |4.5x| today.|It falls");
    expect(shown(container, "c2")).toBe("one|two");
    for (let i = 0; i < 3; i++) rerender(view({ onRequestComment: () => {} }));
    rerender(view({ selectedCommentId: "c1" }));
    expect(shown(container, "c1")).toBe("leverage| is |4.5x| today.|It falls");
    expect(container.querySelectorAll("mark.is-active").length).toBe(5);
    expect(container.textContent).toContain("Net leverage is 4.5x today.");
    fireEvent.click(container.querySelector('mark[data-review-cmt="c2"]')!);
    expect(onClick).toHaveBeenCalledWith("c2");
  });

  it("shows a cited passage", () => {
    const { container } = render(
      <TextReviewViewer
        {...base}
        mode="markdown"
        content={content}
        comments={[]}
        highlight="falls to 4.0x"
        onClickCommentMark={() => {}}
      />,
    );
    expect(container.querySelector("mark[data-cite-hit]")?.textContent).toBe("falls to 4.0x");
  });

  it("counts blank CSV lines, and shows the row a comment is on however far down", () => {
    const csv = `Name,Amount\n\nTLB,250\n${Array.from({ length: 900 }, (_, i) => `r${i},${i}`).join("\n")}`;
    const { container, rerender } = render(
      <TextReviewViewer {...base} mode="csv" content={csv} comments={[]} onClickCommentMark={() => {}} />,
    );
    expect(container.querySelector('[data-csv-cell="A3"]')?.textContent).toBe("TLB");
    expect(container.querySelector('[data-csv-cell="B800"]')).toBeNull();
    rerender(
      <TextReviewViewer
        {...base}
        mode="csv"
        content={csv}
        comments={[]}
        focusAnchor={{ kind: "cell", range: "B800" } as any}
        onClickCommentMark={() => {}}
      />,
    );
    expect(container.querySelector('[data-csv-cell="B800"]')?.textContent).toBe("796");
  });

  it("splits a semicolon CSV, as Excel saves it where the decimal mark is a comma, at its semicolons only", () => {
    const table = (csv: string) => {
      const { container, unmount } = render(
        <TextReviewViewer {...base} mode="csv" content={csv} comments={[]} onClickCommentMark={() => {}} />,
      );
      const cell = (ref: string) => container.querySelector(`[data-csv-cell="${ref}"]`)?.textContent;
      const got = [cell("A2"), cell("B2"), cell("C2")];
      unmount();
      return got;
    };
    expect(table('\uFEFFName;Amount\r\nAcme;1.250,50\r\n"Beta; Co";300\r\n')).toEqual([
      "Acme",
      "1.250,50",
      undefined,
    ]);
    expect(table("Name,Notes\nAcme,senior; secured\nBeta,none\n")).toEqual([
      "Acme",
      "senior; secured",
      undefined,
    ]);
    expect(table('Name,"Notes; other"\nAcme,"a; b"\nBeta,"c; d"\n')).toEqual(["Acme", "a; b", undefined]);
    expect(table("US;CA,5\nFR;DE,6\n")).toEqual(["FR;DE", "6", undefined]);
    expect(table("Notes\nsenior; secured\nnone\n")).toEqual(["senior; secured", undefined, undefined]);
    expect(table("a;b\tc\nd;e\tf\n")).toEqual(["d;e\tf", undefined, undefined]);
  });
});

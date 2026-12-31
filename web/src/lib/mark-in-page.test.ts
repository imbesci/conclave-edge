import { expect, it } from "vitest";

import { goToWords, wordsIn } from "./mark-in-page";

const page = (html: string) => {
  const el = document.createElement("div");
  el.innerHTML = html;
  document.body.append(el);
  return el;
};

it("finds words that are spread over several runs of a line", () => {
  const el = page(
    "<p><span>The Cure </span><b>Amount may</b><i> not exceed “$25</i><span>.0 million”.</span></p>",
  );
  expect(wordsIn(el, 'cure amount may not exceed "$25.0 million"')?.toString()).toBe(
    "Cure Amount may not exceed “$25.0 million”",
  );
  expect(wordsIn(el, "Net leverage")).toBeNull();
});

it("goes to a paragraph by its place in the file, and gives up when it isn't there", async () => {
  const p = (n: number, text: string) =>
    `<div data-docx-paragraph-host data-docx-paragraph-node-index="${n}">${text}</div>`;
  const el = page(p(0, "Terms") + p(1, "The fee is 2%.") + p(4, "The fee is 2%."));
  const at = { node: 4, share: 0.5, block: "The fee is 2%.", words: "fee is 2%", exact: true };
  el.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(0, 400, 10, 10);
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 400, 10, 10);
  expect(await goToWords(el, at, () => false)).toBe(true);
  expect(await goToWords(el, { ...at, node: 9 }, () => false)).toBe(false);
  expect(await goToWords(el, { ...at, node: 9 }, () => true)).toBe(false);
});

it("goes to the table row that holds all of the cells", async () => {
  const cell = (n: number, text: string) =>
    `<td><div data-docx-paragraph-host data-docx-paragraph-node-index="${n}">${text}</div></td>`;
  const row = (...cells: string[]) => `<tr>${cells.map((c) => cell(5, c)).join("")}</tr>`;
  const el = page(`<table>${row("Total", "900.0", "2.9x")}${row("Total", "1,250.0", "4.1x")}</table>`);
  let marked = "";
  const css =
    (globalThis as { CSS?: { highlights?: unknown } }).CSS ??
    (((globalThis as { CSS?: object }).CSS = {}) as { highlights?: unknown });
  css.highlights = {
    set: (_: string, h: { r: Range }) => {
      marked = h.r.toString();
    },
    delete: () => true,
  };
  (globalThis as { Highlight?: unknown }).Highlight = class {
    constructor(public r: Range) {}
  };
  const at = {
    node: 5,
    share: 0.5,
    block: "Total",
    words: "Total 1,250.0 4.1x",
    exact: false,
    row: ["Total", "1,250.0", "4.1x"],
  };
  expect(await goToWords(el, at, () => false)).toBe(true);
  expect(marked).toBe("Total1,250.04.1x");
});

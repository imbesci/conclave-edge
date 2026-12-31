import { expect, it } from "vitest";

import { routePath } from "./route-path";
import { parseRoute } from "./parse-route";

it("points at one widget on the Home page", () => {
  expect(parseRoute("/board", "", "#wg_12ab")).toEqual({ view: "board", widgetId: "wg_12ab" });
  expect(parseRoute("/board", "", "#wgs_12ab")).toEqual({ view: "board", shareId: "wgs_12ab" });
  expect(routePath({ view: "board", shareId: "wgs_12ab" })).toBe("/board#wgs_12ab");
  expect(parseRoute("/board/tb_12ab", "", "")).toEqual({ view: "board", boardId: "tb_12ab" });
  expect(routePath({ view: "board", boardId: "tb_12ab" })).toBe("/board/tb_12ab");
  expect(parseRoute("/board", "", "#<x>")).toEqual({ view: "board" });
  expect(routePath({ view: "board", widgetId: "wg_12ab" })).toBe("/board#wg_12ab");
});

it("opens a published page at /a/", () => {
  const page = { view: "page", pageId: "pg_12ab" };
  expect(parseRoute("/a/pg_12ab")).toMatchObject(page);
  expect(parseRoute("/a/pg_12ab", "?check=pgs_1")).toEqual({ ...page, shareId: "pgs_1" });
  expect(routePath({ view: "page", pageId: "pg_12ab", shareId: "pgs_1" })).toBe("/a/pg_12ab?check=pgs_1");
});

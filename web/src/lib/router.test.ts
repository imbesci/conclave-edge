import { expect, it } from "vitest";

import { parseRoute, routePath } from "./router";

it("opens a page at /a/, and still at the /p/ of the first links", () => {
  const page = { view: "page", pageId: "pg_12ab" };
  expect(parseRoute("/a/pg_12ab")).toMatchObject(page);
  expect(parseRoute("/p/pg_12ab")).toMatchObject(page);
  expect(parseRoute("/a/pg_12ab", "?check=pgs_1")).toEqual({ ...page, shareId: "pgs_1" });
  expect(routePath({ view: "page", pageId: "pg_12ab", shareId: "pgs_1" })).toBe("/a/pg_12ab?check=pgs_1");
});

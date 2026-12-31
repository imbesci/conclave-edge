import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";
import { FeaturesContext } from "@/lib/account/feature-flags";
import { NavigateContext } from "@/lib/navigation/navigate-context";
import { pagesApi, type PageInfo } from "@/lib/pages/pages-api";
import { PageCards } from "./PageCards";

afterEach(() => vi.restoreAllMocks());

const page = (id: string, over: Partial<PageInfo> = {}) =>
  ({
    page_id: id,
    title: `Title ${id}`,
    archived: false,
    audience: "session",
    via: "session",
    space_name: "Falcon",
    space_kind: "private",
    ...over,
  }) as PageInfo;

it("shows each page an answer published, and opens it in the app", async () => {
  vi.spyOn(pagesApi, "get").mockImplementation(async (id) =>
    page(id, id === "pg_2" ? { audience: "owner" } : {}),
  );
  const go = vi.fn();
  render(
    <NavigateContext value={go}>
      <PageCards pages={[{ page_id: "pg_1" }, { page_id: "pg_2" }]} />
    </NavigateContext>,
  );
  const link = await screen.findByRole("link", { name: "Open Title pg_1" });
  expect(link.getAttribute("href")).toBe("/a/pg_1");
  expect(screen.getByText("Page · People in Falcon")).toBeTruthy();
  expect(screen.getByText("Page · Only you")).toBeTruthy();
  fireEvent.click(link);
  expect(go).toHaveBeenCalledWith({ view: "page", pageId: "pg_1" });
});

it("shows nothing for a page that is gone or not theirs to open", async () => {
  vi.spyOn(pagesApi, "get").mockImplementation(async (id) => {
    if (id === "pg_1") throw new ApiError(404, "not found");
    return page(id, { archived: true });
  });
  await act(
    async () => void render(<PageCards pages={[{ page_id: "pg_1" }, { page_id: "pg_2" }, null, "x"]} />),
  );
  expect(screen.queryByTestId("page-card")).toBeNull();
});

it("asks for nothing while pages are turned off", async () => {
  const get = vi.spyOn(pagesApi, "get");
  await act(
    async () =>
      void render(
        <FeaturesContext value={{ pages: false }}>
          <PageCards pages={[{ page_id: "pg_1" }]} />
        </FeaturesContext>,
      ),
  );
  expect(get).not.toHaveBeenCalled();
});

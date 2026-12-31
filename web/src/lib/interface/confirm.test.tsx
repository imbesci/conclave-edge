import fs from "node:fs";
import path from "node:path";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { confirmDialog } from "./confirm";

afterEach(() => document.querySelectorAll("[data-test-page]").forEach((el) => el.remove()));

it("asks in the app, starts on the safe choice for deletions, and gives focus back", async () => {
  const page = document.body.appendChild(document.createElement("button"));
  page.setAttribute("data-test-page", "");
  page.focus();

  const deleting = confirmDialog({ title: "Delete it?", confirm: "Delete", danger: true });
  await screen.findByRole("alertdialog", { name: "Delete it?" });
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Cancel"));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(await deleting).toBe(true);
  expect(document.activeElement).toBe(page);

  const archiving = confirmDialog({ title: "Archive it?", confirm: "Archive" });
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Archive"));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await archiving).toBe(false);
});

it("Escape says no without reaching the page's own shortcuts, and a new question replaces an open one", async () => {
  const shortcut = vi.fn();
  window.addEventListener("keydown", shortcut, true);
  const first = confirmDialog({ title: "First?", confirm: "Yes" });
  const second = confirmDialog({ title: "Second?", confirm: "Yes" });
  expect(await first).toBe(false);
  await screen.findByRole("alertdialog", { name: "Second?" });
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(await second).toBe(false);
  expect(shortcut).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(shortcut).toHaveBeenCalledTimes(1);
  window.removeEventListener("keydown", shortcut, true);
});

it("no code uses the browser's own popups", () => {
  const src = path.resolve(__dirname, "../..");
  const found = (fs.readdirSync(src, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .filter((f) => {
      const code = fs.readFileSync(path.join(src, f), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
      return /\b(?:window|globalThis)\.(?:confirm|alert|prompt)\b|(?<![\w.])(?:confirm|alert|prompt)\(\s*["'`]/.test(
        code,
      );
    });
  expect(found, "use confirmDialog from @/lib/interface/confirm").toEqual([]);
});

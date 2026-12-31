import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { App } from "@/app/App";
import { api, clearClientCaches, signedInAs, signInAs, type Space } from "@/lib/api";
import { featureFlagsApi } from "@/lib/account/feature-flags";
import { getSpaceMonitorsCached } from "@/lib/monitors/room-monitors";
import { monitorsApi } from "@/lib/monitors/monitors-api";
import { pagesApi } from "@/lib/pages/pages-api";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import * as browserPush from "@/lib/notifications/browser-push";
import * as liveUpdates from "@/lib/notifications/live-me";
import { notificationsApi } from "@/lib/notifications/notifications-api";

const room = (name: string) => ({ space_id: name, name, kind: "private", member: true }) as unknown as Space;

beforeEach(() => {
  vi.restoreAllMocks();
  clearClientCaches();
  localStorage.setItem("conclave.navCollapsed", "0");
  signInAs("ana");
  window.history.replaceState(null, "", "/inbox");
  vi.spyOn(api, "authConfig").mockResolvedValue({ mode: "dev" });
  vi.spyOn(api, "me").mockImplementation(
    async () => ({ principal_id: signedInAs()!, display_name: signedInAs()!, roles: [] }) as never,
  );
  vi.spyOn(api, "spaces").mockResolvedValue([room("Project Falcon")]);
  vi.spyOn(api, "models").mockResolvedValue({ models: [], default_model: "" } as never);
  vi.spyOn(api, "approvals").mockResolvedValue([]);
  vi.spyOn(featureFlagsApi, "pendingCount").mockResolvedValue({ count: 0 } as never);
  vi.spyOn(calculatorLibraryApi, "pendingPromotionCount").mockResolvedValue({ count: 0 } as never);
  vi.spyOn(pagesApi, "toCheck").mockResolvedValue([]);
  vi.spyOn(widgetsApi, "toCheck").mockResolvedValue([]);
  vi.spyOn(api, "inbox").mockResolvedValue({ approvals: [], alerts: [], finished: [], mentions: [] });
  vi.spyOn(liveUpdates, "liveMe").mockReturnValue({ close: vi.fn(), reconnect: vi.fn() });
  vi.spyOn(notificationsApi, "unread").mockResolvedValue({
    rooms: [],
    notifications: 0,
    cap: 100,
  });
  vi.spyOn(browserPush, "disableBrowserPush").mockResolvedValue(undefined as never);
});
afterEach(() => {
  signInAs(null);
  localStorage.removeItem("conclave.navCollapsed");
  window.history.replaceState(null, "", "/");
});

it("does not offer the developer names when the sign-in settings can't be loaded", async () => {
  signInAs(null);
  const config = vi.spyOn(api, "authConfig").mockRejectedValue(new Error("502"));
  render(<App />);
  await screen.findByText("Can't reach Conclave");
  expect(screen.queryByText(/pick a persona/)).toBeNull();
  config.mockResolvedValue({ mode: "entra" });
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByLabelText("Entra ID Bearer token");
  expect(screen.queryByText(/pick a persona/)).toBeNull();
});

it("forgets a name picked for development when people sign in another way", async () => {
  vi.spyOn(api, "authConfig").mockResolvedValue({ mode: "entra" });
  render(<App />);
  await screen.findByLabelText("Entra ID Bearer token");
  expect(signedInAs()).toBeNull();
});

it("shows nothing of the previous person after sign-out, not even from a request still under way", async () => {
  const many = [room("Project Falcon"), ...Array.from({ length: 14 }, (_, i) => room(`Room ${i}`))];
  vi.spyOn(api, "spaces").mockResolvedValue(many);
  render(<App />);
  await screen.findByText("Project Falcon");
  fireEvent.click(screen.getByRole("button", { name: /^Show \d+ more$/ }));
  fireEvent.change(screen.getByPlaceholderText(/filter/i), { target: { value: "Falcon" } });

  let late: (s: Space[]) => void = () => undefined;
  vi.spyOn(api, "spaces").mockReturnValue(new Promise((done) => (late = done)));
  await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: /archived/i })[0]!));
  const accountBtn = screen.getByTestId("account-menu-btn");
  fireEvent.pointerDown(accountBtn, { button: 0, ctrlKey: false });
  fireEvent.click(accountBtn);
  await act(async () => void fireEvent.click(await screen.findByRole("menuitem", { name: /sign out/i })));
  await screen.findByTestId("conclave-sign-in");
  await act(async () => late([room("Project Falcon")]));

  vi.spyOn(api, "spaces").mockReturnValue(new Promise(() => undefined));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: /\bben\b/i })));
  await waitFor(() => expect(screen.queryByTestId("conclave-sign-in")).toBeNull());
  expect(screen.queryByText("Project Falcon")).toBeNull();
  expect(screen.queryByDisplayValue("Falcon")).toBeNull();
});

it("forgets a room's monitors with the other caches", async () => {
  const list = vi.spyOn(monitorsApi, "list").mockResolvedValue({ monitors: [{ monitor_id: "m1" }] } as never);
  await getSpaceMonitorsCached("s1");
  await getSpaceMonitorsCached("s1");
  expect(list).toHaveBeenCalledTimes(1);
  clearClientCaches();
  await getSpaceMonitorsCached("s1");
  expect(list).toHaveBeenCalledTimes(2);
});

it("polls only while the page can be seen, and hears of new approvals from the live stream", async () => {
  let live: Parameters<typeof notifications.liveMe>[0] = () => undefined;
  vi.spyOn(liveUpdates, "liveMe").mockImplementation(
    (on) => ((live = on), { close: vi.fn(), reconnect: vi.fn() }),
  );
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(<App />);
    await screen.findByText("Project Falcon");
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    const asked = () =>
      [vi.mocked(api.spaces).mock.calls.length, vi.mocked(api.approvals).mock.calls.length] as const;
    const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

    let [rooms, approvals] = asked();
    await wait(20_000);
    expect(asked()).toEqual([rooms + 4, approvals]);
    await wait(45_000);
    expect(asked()).toEqual([rooms + 13, approvals + 1]);

    [rooms, approvals] = asked();
    await act(async () => {
      live({ what: ["notifications"] });
      live({ what: ["pending"] });
    });
    await wait(4_500);
    expect(asked()[1]).toBe(approvals + 1);

    await act(async () => live({ connected: true }));
    [rooms, approvals] = asked();
    await act(async () => {
      live({ what: ["rooms"] });
      live({ what: ["rooms"] });
      live({ what: ["all"] });
    });
    await wait(4_500);
    expect(asked()).toEqual([rooms + 1, approvals + 1]);
    await wait(50_000);
    expect(asked()).toEqual([rooms + 1, approvals + 1]);
    await wait(30_000);
    expect(asked()).toEqual([rooms + 2, approvals + 1]);
    await act(async () => live({ connected: false }));
    await wait(20_000);
    expect(asked()[0]).toBe(rooms + 6);

    await act(async () => live({ connected: true }));
    [rooms, approvals] = asked();
    hidden.mockReturnValue(true);
    await act(async () => live({ what: ["rooms"] }));
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await wait(120_000);
    expect(asked()).toEqual([rooms, approvals]);
    hidden.mockReturnValue(false);
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(asked()).toEqual([rooms + 1, approvals + 1]);
  } finally {
    vi.useRealTimers();
  }
});

it("asks which models are enabled again when the page is looked at and now and then, for an admin may have changed the provider", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(<App />);
    await screen.findByText("Project Falcon");
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    const asked = () => vi.mocked(api.models).mock.calls.length;
    const before = asked();
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(asked()).toBe(before + 1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(65_000)));
    expect(asked()).toBe(before + 2);
  } finally {
    vi.useRealTimers();
  }
});

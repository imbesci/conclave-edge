import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { App } from "@/App";
import { api, clearClientCaches, signedInAs, signInAs, type Space } from "@/lib/api";
import { getSpaceMonitorsCached, monitorsApi } from "@/lib/monitors";
import * as notifications from "@/lib/notifications";

const room = (name: string) => ({ space_id: name, name, kind: "private", member: true }) as unknown as Space;

beforeEach(() => {
  vi.restoreAllMocks();
  clearClientCaches();
  signInAs("ana");
  window.history.replaceState(null, "", "/inbox");
  vi.spyOn(api, "authConfig").mockResolvedValue({ mode: "dev" });
  vi.spyOn(api, "me").mockImplementation(async () => ({ principal_id: signedInAs()!, display_name: signedInAs()!, roles: [] }) as never);
  vi.spyOn(api, "spaces").mockResolvedValue([room("Project Falcon")]);
  vi.spyOn(api, "models").mockResolvedValue({ models: [], default_model: "" } as never);
  vi.spyOn(api, "approvals").mockResolvedValue([]);
  vi.spyOn(api, "inbox").mockResolvedValue({ approvals: [], alerts: [], finished: [], mentions: [] });
  vi.spyOn(notifications, "liveMe").mockReturnValue({ close: vi.fn(), reconnect: vi.fn() });
  vi.spyOn(notifications.notificationsApi, "unread").mockResolvedValue({ rooms: [], notifications: 0, cap: 100 });
  vi.spyOn(notifications, "disableBrowserPush").mockResolvedValue(undefined as never);
});
afterEach(() => {
  signInAs(null);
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
  await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: /archived/i })[0]!)); // asks for the rooms again
  fireEvent.click(screen.getByTestId("account-menu-btn"));
  await act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: /sign out/i })));
  await screen.findByTestId("conclave-sign-in");
  await act(async () => late([room("Project Falcon")]));

  vi.spyOn(api, "spaces").mockReturnValue(new Promise(() => undefined)); // the next person's own list is slow
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "ben" })));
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

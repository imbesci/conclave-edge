import { act, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "@/App";
import { api, clearClientCaches, signInAs } from "@/lib/api";
import * as notificationsMod from "@/lib/notifications";
import { notificationsApi } from "@/lib/notifications";
import { InboxView } from "./InboxView";

describe("InboxView approval deep-link request loop (A74)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearClientCaches();
    signInAs("alice");
    window.history.replaceState(null, "", "/inbox/apr_1");
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
    signInAs(null);
  });

  it("does not loop mark/approvalDetail when parent re-renders on onNotificationsChanged", async () => {
    vi.spyOn(api, "inbox").mockResolvedValue({
      approvals: [],
      alerts: [],
      finished: [],
      mentions: [],
    });

    let markCalls = 0;
    let detailCalls = 0;
    vi.spyOn(notificationsApi, "mark").mockImplementation(async () => {
      markCalls += 1;
      // Cap runaway loop in test so a failing assertion finishes cleanly
      if (markCalls > 15) return { changed: 0 };
      return { changed: 1 };
    });
    vi.spyOn(notificationsApi, "approvalDetail").mockImplementation(async () => {
      detailCalls += 1;
      return {
        approval_id: "apr_1",
        status: "approved",
        tool: "email.send",
        approver: "alice",
        summary: {},
        stages: [{ role: "desk", status: "approved", decided_by: "bob" }],
      };
    });

    function Harness() {
      const [renders, setRenders] = useState(0);
      return (
        <InboxView
          focusApprovalId="apr_1"
          onOpenSpace={vi.fn()}
          onOpenTask={vi.fn()}
          onNotificationsChanged={() => {
            if (renders < 10) setRenders((n) => n + 1);
          }}
        />
      );
    }

    render(<Harness />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });

    expect(markCalls).toBe(1);
    expect(detailCalls).toBe(1);
  });

  it("keeps request counts bounded across App renders when opened at /inbox/:approvalId", async () => {
    vi.spyOn(api, "authConfig").mockResolvedValue({ mode: "dev" } as any);
    vi.spyOn(api, "me").mockResolvedValue({
      principal_id: "alice",
      display_name: "Alice",
      roles: [],
    } as any);
    vi.spyOn(api, "spaces").mockResolvedValue([]);
    vi.spyOn(api, "models").mockResolvedValue({ providers: [], default: "" } as any);
    vi.spyOn(api, "approvals").mockResolvedValue([]);
    vi.spyOn(api, "inbox").mockResolvedValue({
      approvals: [],
      alerts: [],
      finished: [],
      mentions: [],
    });

    let liveCb: ((u: notificationsMod.MeLiveUpdate) => void) | null = null;
    vi.spyOn(notificationsMod, "liveMe").mockImplementation((cb) => {
      liveCb = cb;
      return { close: vi.fn(), reconnect: vi.fn() };
    });

    let markCalls = 0;
    let detailCalls = 0;
    let unreadCalls = 0;
    vi.spyOn(notificationsApi, "mark").mockImplementation(async () => {
      markCalls += 1;
      return { changed: 1 };
    });
    vi.spyOn(notificationsApi, "approvalDetail").mockImplementation(async () => {
      detailCalls += 1;
      return {
        approval_id: "apr_1",
        status: "pending",
        tool: "email.send",
        approver: "alice",
        summary: {},
      };
    });
    vi.spyOn(notificationsApi, "unread").mockImplementation(async () => {
      unreadCalls += 1;
      // Cap runaway loop in test while still exposing > 1 calls
      if (unreadCalls > 12) {
        return { rooms: [], notifications: 0, cap: 100 };
      }
      return { rooms: [], notifications: unreadCalls, cap: 100 };
    });

    render(<App />);

    await waitFor(() => expect(markCalls).toBeGreaterThanOrEqual(1));

    // Simulate live unread updates that cause App to re-render several times
    await act(async () => {
      liveCb?.({ type: "changed", unread: { rooms: [], notifications: 3, cap: 100 } });
      liveCb?.({ type: "changed", unread: { rooms: [], notifications: 4, cap: 100 } });
      await new Promise((r) => setTimeout(r, 100));
    });

    expect(markCalls).toBe(1);
    expect(detailCalls).toBe(1);
    expect(unreadCalls).toBe(1);
  });

  it("omits routine finished chat replies from the Inbox view", async () => {
    window.history.replaceState(null, "", "/inbox");
    vi.spyOn(api, "inbox").mockResolvedValue({
      approvals: [],
      alerts: [],
      finished: [
        {
          message_id: "msg_1",
          space_id: "sp_1",
          space_name: "Hi",
          space_kind: "personal",
          author: "agent:lead",
          task_id: "tsk_1",
          text: "Hi Frank! Good to see you again.",
          note: null,
          created_at: new Date().toISOString(),
        },
      ],
      mentions: [],
    });

    const { findByText, queryByText } = render(
      <InboxView onOpenSpace={vi.fn()} onOpenTask={vi.fn()} />,
    );

    expect(await findByText("All caught up")).toBeTruthy();
    expect(queryByText("Finished")).toBeNull();
    expect(queryByText("Hi Frank! Good to see you again.")).toBeNull();
  });
});

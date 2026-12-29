import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "@/App";
import { api, clearClientCaches, signInAs } from "@/lib/api";
import { featureFlagsApi } from "@/lib/feature-flags";
import * as notificationsMod from "@/lib/notifications";
import { notificationsApi } from "@/lib/notifications";
import { calculatorLibraryApi } from "@/lib/scenarios";
import { verificationApi } from "@/lib/verification";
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

  it("clears sidebar badge and unread count immediately when a feature approval is actioned in Inbox", async () => {
    window.history.replaceState(null, "", "/inbox");
    vi.spyOn(api, "authConfig").mockResolvedValue({ mode: "dev" } as any);
    vi.spyOn(api, "me").mockResolvedValue({
      principal_id: "alice",
      display_name: "Alice",
      roles: [],
      permissions: [],
    } as any);
    vi.spyOn(api, "spaces").mockResolvedValue([]);
    vi.spyOn(api, "models").mockResolvedValue({ providers: [], default: "" } as any);
    vi.spyOn(api, "approvals").mockResolvedValue([]);
    vi.spyOn(verificationApi, "getSendCheck").mockRejectedValue(new Error("none"));

    let pending = 1;
    vi.spyOn(featureFlagsApi, "pendingCount").mockImplementation(async () => ({ count: pending }));
    vi.spyOn(calculatorLibraryApi, "pendingPromotionCount").mockResolvedValue({ count: 0 });
    vi.spyOn(notificationsApi, "unread").mockImplementation(async () => ({
      rooms: [],
      notifications: pending,
      approval_notifications: pending,
      cap: 100,
    }));
    vi.spyOn(api, "inbox").mockImplementation(async () => ({
      approvals: [],
      feature_requests: pending
        ? [
            {
              request_id: "freq_1",
              feature_key: "diagrams",
              feature_name: "Diagrams",
              action: "enable",
              desired_state: {},
              reason: "Enable diagrams",
              requested_by: "bob",
              requested_by_name: "Bob",
              stages: [{ kind: "owner", label: "Feature owner", status: "pending" }],
              current_stage: 0,
              status: "pending",
              created_at: new Date().toISOString(),
              can_decide: true,
            } as any,
          ]
        : [],
      calculator_promotions: [],
      alerts: [],
      finished: [],
      mentions: [],
    }));
    vi.spyOn(featureFlagsApi, "decideRequest").mockImplementation(async () => {
      pending = 0;
      return { applied: true, request: {} as any };
    });
    vi.spyOn(notificationsMod, "liveMe").mockImplementation((cb) => {
      // Seed initial unread count over live stream
      setTimeout(
        () =>
          cb({
            type: "changed",
            what: ["all"],
            unread: { rooms: [], notifications: 1, approval_notifications: 1, cap: 100 },
          }),
        0,
      );
      return { close: vi.fn(), reconnect: vi.fn() };
    });

    const { container } = render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("feature-approval-card-freq_1")).toBeTruthy();
      expect(container.querySelector(".nav-rail-badge")?.textContent).toBe("1");
    });

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() => {
      expect(screen.queryByTestId("feature-approval-card-freq_1")).toBeNull();
      expect(container.querySelector(".nav-rail-badge")).toBeNull();
      expect(document.title).toBe("Conclave");
    });
  });

  it("refreshes inbox and badges when deciding a feature request fails with 409 conflict", async () => {
    const onApprovalsChanged = vi.fn();
    let pending = 1;
    vi.spyOn(api, "inbox").mockImplementation(async () => ({
      approvals: [],
      feature_requests: pending
        ? [
            {
              request_id: "freq_stale",
              feature_key: "diagrams",
              feature_name: "Diagrams",
              action: "enable",
              desired_state: {},
              reason: "Stale request",
              requested_by: "bob",
              requested_by_name: "Bob",
              stages: [{ kind: "owner", label: "Feature owner", status: "pending" }],
              current_stage: 0,
              status: "pending",
              created_at: new Date().toISOString(),
              can_decide: true,
            } as any,
          ]
        : [],
      calculator_promotions: [],
      alerts: [],
      finished: [],
      mentions: [],
    }));
    const { ApiError } = await import("@/lib/api");
    vi.spyOn(featureFlagsApi, "decideRequest").mockImplementation(async () => {
      pending = 0;
      throw new ApiError(409, "Request already expired");
    });

    render(
      <InboxView
        onOpenSpace={vi.fn()}
        onOpenTask={vi.fn()}
        onApprovalsChanged={onApprovalsChanged}
      />,
    );

    expect(await screen.findByTestId("feature-approval-card-freq_stale")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() => {
      expect(onApprovalsChanged).toHaveBeenCalled();
      expect(screen.queryByTestId("feature-approval-card-freq_stale")).toBeNull();
    });
  });
});

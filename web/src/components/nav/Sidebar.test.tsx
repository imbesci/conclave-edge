import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Person, Space } from "@/lib/api";
import { FeaturesProvider } from "@/lib/feature-flags";
import { Sidebar } from "./Sidebar";

const me: Person = {
  principal_id: "ana",
  display_name: "Ana Reyes",
  permissions: [],
};

const sampleSpaces: Space[] = [
  {
    space_id: "ps_1",
    kind: "personal",
    name: "Q4 Covenant Analysis",
    member: true,
  } as Space,
  {
    space_id: "sp_1",
    kind: "private",
    name: "Northwind Credit Desk",
    member: true,
  } as Space,
];

function renderSidebar(overrides: Partial<Parameters<typeof Sidebar>[0]> = {}) {
  const onCollapse = vi.fn();
  const onNavigate = vi.fn();
  const onShowArchived = vi.fn();
  const props: Parameters<typeof Sidebar>[0] = {
    me,
    route: { view: "space", spaceId: "ps_1" },
    spaces: sampleSpaces,
    activeSpaceId: "ps_1",
    unreadBySpace: {},
    unreadCap: 100,
    approvals: 0,
    notifications: 2,
    hasAdmin: false,
    isDark: true,
    devSignIn: true,
    collapsed: false,
    mobileOpen: false,
    resizing: false,
    width: 272,
    navRef: { current: null },
    onShowArchived,
    onCollapse,
    onCloseMobile: vi.fn(),
    onResizeStart: vi.fn(),
    onNavigate,
    onSearch: vi.fn(),
    onNewChat: vi.fn(),
    onRename: vi.fn(),
    onArchive: vi.fn(),
    onToggleTheme: vi.fn(),
    onPreferences: vi.fn(),
    onSignOut: vi.fn(),
    onHoverSpace: vi.fn(),
    onHoverPlace: vi.fn(),
    onHoverEnd: vi.fn(),
    ...overrides,
  };
  const view = render(
    <FeaturesProvider features={{}}>
      <Sidebar {...props} />
    </FeaturesProvider>,
  );
  return { ...view, onCollapse, onNavigate, onShowArchived };
}

describe("Whisper Rail Sidebar", () => {
  it("renders the 56px icon rail alongside the chat list drawer on desktop and toggles collapse from Chats", () => {
    const { container, onCollapse } = renderSidebar();
    expect(container.querySelector("nav.nav.is-whisper")).toBeTruthy();
    expect(container.querySelector(".whisper-rail")).toBeTruthy();
    expect(container.querySelector(".whisper-drawer")).toBeTruthy();
    expect(screen.getByText("Q4 Covenant Analysis")).toBeTruthy();
    expect(screen.getByText("Northwind Credit Desk")).toBeTruthy();

    // Clicking Chats while already on a space view toggles the collapsible chat drawer
    fireEvent.click(screen.getByRole("button", { name: "Chats and spaces" }));
    expect(onCollapse).toHaveBeenCalledWith(true);
  });

  it("hides the chat drawer when collapsed to rail-only and navigates to lastSpaceId from Chats on non-space views", () => {
    const { container, onCollapse, onNavigate } = renderSidebar({
      route: { view: "inbox" },
      activeSpaceId: null,
      lastSpaceId: "sp_1",
      collapsed: true,
    });
    expect(container.querySelector("nav.nav.is-whisper.is-rail")).toBeTruthy();
    expect(container.querySelector(".whisper-drawer")).toBeNull();
    // Inbox count badge is visible on the rail and .me still includes display_name for screen readers / E2E
    expect(container.querySelector(".nav-rail-badge")?.textContent).toBe("2");
    expect(container.querySelector(".me")?.textContent).toContain("Ana Reyes");

    fireEvent.click(screen.getByRole("button", { name: "Chats and spaces" }));
    expect(onCollapse).toHaveBeenCalledWith(false);
    expect(onNavigate).toHaveBeenCalledWith({ view: "space", spaceId: "sp_1" });
  });

  it("reveals archived chats even when the Chats section was collapsed", () => {
    const archivedSpace = {
      space_id: "ps_old",
      kind: "personal",
      name: "Archived Q2 Memo",
      member: true,
      archived_at: "2026-12-01T00:00:00Z",
    } as Space;
    const { onShowArchived } = renderSidebar({
      spaces: [...sampleSpaces, archivedSpace],
    });
    // Collapse the Chats section first
    const chatsHeader = screen.getByRole("button", { name: "Chats" });
    fireEvent.click(chatsHeader);
    expect(screen.queryByText("Q4 Covenant Analysis")).toBeNull();

    // Clicking Archived in the drawer footer forces Chats open and displays archived rows
    const archivedBtn = screen.getByRole("button", { name: "Archived" });
    fireEvent.click(archivedBtn);
    expect(onShowArchived).toHaveBeenCalledWith(true);
    expect(screen.getByText("Archived Q2 Memo")).toBeTruthy();
    expect(archivedBtn.getAttribute("aria-expanded")).toBe("true");
  });

  it("renders the labeled single-column drawer when mobileOpen is true", () => {
    const { container } = renderSidebar({ mobileOpen: true, collapsed: true });
    expect(container.querySelector("nav.nav.mobile-open")).toBeTruthy();
    expect(container.querySelector(".whisper-rail")).toBeNull();
    expect(screen.getByRole("button", { name: "Close navigation" })).toBeTruthy();
    expect(screen.getByText("Q4 Covenant Analysis")).toBeTruthy();
  });

  it("does not double-count unread approval notifications alongside pending approvals", () => {
    const { container } = renderSidebar({
      approvals: 1,
      notifications: 2,
      approvalNotifications: 1,
    });
    expect(container.querySelector(".nav-rail-badge")?.textContent).toBe("2");
    const inboxBtn = screen.getByRole("button", { name: /Inbox/i });
    expect(inboxBtn.getAttribute("title")).toBe("Inbox (1 to approve, 1 unread)");
  });
});

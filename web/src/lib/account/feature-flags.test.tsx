import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FeatureGate, FeaturesProvider, featureForRoute } from "./feature-flags";
import { Sidebar } from "../../components/nav/Sidebar";
import type { Person } from "../api";

const person: Person = {
  principal_id: "ana",
  display_name: "Ana Reyes",
  permissions: [],
};

function renderSidebar(features: Record<string, boolean>) {
  return render(
    <FeaturesProvider features={features}>
      <Sidebar
        me={person}
        route={{ view: "inbox" }}
        spaces={[]}
        activeSpaceId={null}
        unreadBySpace={{}}
        unreadCap={100}
        approvals={0}
        notifications={0}
        hasAdmin={false}
        isDark={false}
        devSignIn={true}
        collapsed={false}
        mobileOpen={false}
        resizing={false}
        width={244}
        navRef={{ current: null }}
        onShowArchived={vi.fn()}
        onCollapse={vi.fn()}
        onCloseMobile={vi.fn()}
        onResizeStart={vi.fn()}
        onNavigate={vi.fn()}
        onSearch={vi.fn()}
        onNewChat={vi.fn()}
        onRename={vi.fn()}
        onArchive={vi.fn()}
        onToggleTheme={vi.fn()}
        onPreferences={vi.fn()}
        onSignOut={vi.fn()}
        onHoverSpace={vi.fn()}
        onHoverPlace={vi.fn()}
        onHoverEnd={vi.fn()}
      />
    </FeaturesProvider>,
  );
}

describe("feature flags UI gating", () => {
  it("shows all places by default and completely hides disabled features immediately on re-render", () => {
    const { rerender } = renderSidebar({});
    expect(screen.getByText("Inbox")).toBeTruthy();
    expect(screen.getByText("Memories")).toBeTruthy();
    expect(screen.getByText("Data rooms")).toBeTruthy();
    expect(screen.getByText("Calculators")).toBeTruthy();
    expect(screen.getByText("Diagrams")).toBeTruthy();
    expect(screen.getByText("Automations")).toBeTruthy();

    rerender(
      <FeaturesProvider
        features={{
          memory: false,
          data_rooms: false,
          calculators: false,
          diagrams: true,
          workflows: false,
          monitors: false,
          skills: false,
        }}
      >
        <Sidebar
          me={person}
          route={{ view: "inbox" }}
          spaces={[]}
          activeSpaceId={null}
          unreadBySpace={{}}
          unreadCap={100}
          approvals={0}
          notifications={0}
          hasAdmin={false}
          isDark={false}
          devSignIn={true}
          collapsed={false}
          mobileOpen={false}
          resizing={false}
          width={244}
          navRef={{ current: null }}
          onShowArchived={vi.fn()}
          onCollapse={vi.fn()}
          onCloseMobile={vi.fn()}
          onResizeStart={vi.fn()}
          onNavigate={vi.fn()}
          onSearch={vi.fn()}
          onNewChat={vi.fn()}
          onRename={vi.fn()}
          onArchive={vi.fn()}
          onToggleTheme={vi.fn()}
          onPreferences={vi.fn()}
          onSignOut={vi.fn()}
          onHoverSpace={vi.fn()}
          onHoverPlace={vi.fn()}
          onHoverEnd={vi.fn()}
        />
      </FeaturesProvider>,
    );

    expect(screen.getByText("Inbox")).toBeTruthy();
    expect(screen.getByText("Diagrams")).toBeTruthy();
    expect(screen.queryByText("Memories")).toBeNull();
    expect(screen.queryByText("Data rooms")).toBeNull();
    expect(screen.queryByText("Calculators")).toBeNull();
    expect(screen.queryByText("Automations")).toBeNull();
  });

  it("gates embedded widgets with FeatureGate and maps routes accurately", () => {
    const { rerender } = render(
      <FeaturesProvider features={{ verification: false, desk_signoff: true }}>
        <FeatureGate flag="verification">
          <span>Verify button</span>
        </FeatureGate>
        <FeatureGate flag="desk_signoff">
          <span>Desk approve</span>
        </FeatureGate>
      </FeaturesProvider>,
    );
    expect(screen.queryByText("Verify button")).toBeNull();
    expect(screen.getByText("Desk approve")).toBeTruthy();

    rerender(
      <FeaturesProvider features={{ verification: true, desk_signoff: true }}>
        <FeatureGate flag="verification">
          <span>Verify button</span>
        </FeatureGate>
        <FeatureGate flag="desk_signoff">
          <span>Desk approve</span>
        </FeatureGate>
      </FeaturesProvider>,
    );
    expect(screen.getByText("Verify button")).toBeTruthy();

    expect(featureForRoute({ view: "grids" })).toBe("data_rooms");
    expect(featureForRoute({ view: "scenarios" })).toBe("calculators");
    expect(featureForRoute({ view: "calculator-builder" })).toBe("calculators");
    expect(featureForRoute({ view: "diagrams" })).toBe("diagrams");
    expect(featureForRoute({ view: "memories" })).toBe("memory");
    expect(featureForRoute({ view: "workflows" })).toBe("workflows");
    expect(featureForRoute({ view: "monitors" })).toBe("monitors");
    expect(featureForRoute({ view: "skills" })).toBe("skills");
    expect(featureForRoute({ view: "connect-chat" })).toBe("microsoft_teams");
    expect(featureForRoute({ view: "inbox" })).toBeNull();
  });
});

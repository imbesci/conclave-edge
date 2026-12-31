import { Loader2 } from "lucide-react";
import { Toaster } from "sonner";

import { FeaturesProvider } from "@/lib/account/feature-flags";
import { routePath } from "@/lib/navigation/route-path";
import { NavigateContext } from "@/lib/navigation/navigate-context";
import { UserPreferencesContext } from "@/lib/account/preferences";
import "../components/notifications/notifications.css";
import { EvidenceProvider } from "../components/viewers/evidence/EvidenceViewer";
import { SignIn } from "../components/sign-in/SignIn";
import { ServerUnreachable } from "./ServerUnreachable";
import { useAppState } from "./hooks/useAppState";
import { useSpaceNavigation } from "./hooks/useSpaceNavigation";
import { useAppSession } from "./hooks/useAppSession";
import { AppShell } from "./AppShell";

export function App() {
  const appState = useAppState();
  const { themeState, route, userFeatures, navLayout, me, navHistory } = appState;
  const { isDark } = themeState;
  const { cmdOpen } = navLayout;
  const { navigate } = navHistory;
  const spaceNavigation = useSpaceNavigation(appState, navigate);
  const appSession = useAppSession(appState, spaceNavigation);
  const { shellState } = appSession;
  const { userPrefsValue, sessionBootstrap } = shellState;
  const { authMode, authChecked, setAuthChecked, unreachable, authError, bootstrapSession } =
    sessionBootstrap;
  if (!authChecked) {
    return (
      <div className="signin">
        <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Loader2 size={15} className="animate-spin" /> Connecting to Conclave…
        </div>
      </div>
    );
  }
  if (!me && unreachable) {
    return <ServerUnreachable setAuthChecked={setAuthChecked} bootstrapSession={bootstrapSession} />;
  }
  if (!me) {
    return (
      <>
        <SignIn authMode={authMode} error={authError} onSignedIn={() => void bootstrapSession(false)} />
        <Toaster
          theme={isDark ? "dark" : "light"}
          position="top-right"
          richColors
          closeButton
          duration={2500}
          toastOptions={{ classNames: { toast: "conclave-toast", closeButton: "conclave-toast-close" } }}
        />
      </>
    );
  }
  return (
    <FeaturesProvider features={userFeatures}>
      <UserPreferencesContext value={userPrefsValue}>
        <NavigateContext value={navigate}>
          <EvidenceProvider
            key={me.principal_id}
            me={me.principal_id}
            routeKey={routePath(route)}
            escapeDisabled={cmdOpen}
          >
            <AppShell appState={appState} me={me} spaceNavigation={spaceNavigation} appSession={appSession} />
          </EvidenceProvider>
        </NavigateContext>
      </UserPreferencesContext>
    </FeaturesProvider>
  );
}

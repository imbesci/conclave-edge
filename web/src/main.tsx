import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./styles.css";
import "./components/ui/controls.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app/App";
import { watchForNewBuild } from "./lib/interface/stale-build";
import { ThemeProvider } from "./lib/interface/theme";
import { configureToastDefaults } from "./lib/interface/toast-config";

configureToastDefaults();
watchForNewBuild();

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Missing #root mount element");
}

createRoot(rootEl).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>,
);

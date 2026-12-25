import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { watchForNewBuild } from "./lib/stale-build";
import { ThemeProvider } from "./lib/theme";
import { configureToastDefaults } from "./lib/toast-config";
import "./styles.css";
import "./components/ui/controls.css";
import "./components/ui/page.css";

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

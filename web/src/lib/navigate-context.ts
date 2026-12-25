import { createContext } from "react";

import type { AppRoute } from "./router";

/** Goes to another page of the app, asking first when something isn't saved. */
export const NavigateContext = createContext<(route: AppRoute) => void>(() => undefined);

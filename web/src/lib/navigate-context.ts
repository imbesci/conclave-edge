import { createContext } from "react";

import type { AppRoute } from "./router";

export const NavigateContext = createContext<(route: AppRoute) => void>(() => undefined);

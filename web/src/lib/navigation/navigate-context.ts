import { createContext } from "react";

import type { AppRoute } from "./route-types";

export const NavigateContext = createContext<(route: AppRoute) => void>(() => undefined);

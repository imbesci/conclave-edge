import { createContext, useContext } from "react";

/** The room a feed, drawer or slot is shown in. */
export const SpaceContext = createContext<{ spaceId: string; me: string }>({ spaceId: "", me: "" });

export const useSpace = () => useContext(SpaceContext);

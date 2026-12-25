import { createContext, useContext } from "react";

/** The room a feed, drawer or slot is shown in. A closed one is only read: nothing in it offers to change it. */
export const SpaceContext = createContext<{ spaceId: string; me: string; closed?: boolean }>({ spaceId: "", me: "" });

export const useSpace = () => useContext(SpaceContext);

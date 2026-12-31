import { createContext, useContext } from "react";

export const SpaceContext = createContext<{ spaceId: string; me: string; closed?: boolean }>({
  spaceId: "",
  me: "",
});

export const useSpace = () => useContext(SpaceContext);

import { createContext, useContext } from "react";
import type { LiveClient, LiveStatus } from "./ws";

export interface LiveContextValue {
  client: LiveClient | null;
  status: LiveStatus;
}

export const LiveContext = createContext<LiveContextValue>({ client: null, status: "offline" });

export function useLive(): LiveContextValue {
  return useContext(LiveContext);
}

let serverClock: { offsetMs: number; exact: boolean } | undefined;

export function observeServerTime(
  said: string | null | undefined,
  clientNowMs = Date.now(),
  { exact = true }: { exact?: boolean } = {},
): number | undefined {
  const serverMs = said ? Date.parse(said) : NaN;
  if (!Number.isFinite(serverMs)) return serverClock?.offsetMs;
  const offsetMs = serverMs + (exact ? 0 : 500) - clientNowMs;
  const isBetter = exact && !serverClock?.exact;
  if (!serverClock || isBetter || Math.abs(offsetMs - serverClock.offsetMs) > (exact ? 250 : 1500)) {
    serverClock = { offsetMs, exact };
  }
  return serverClock.offsetMs;
}

export function resetServerClock(): void {
  serverClock = undefined;
}

export const getServerClockOffsetMs = (): number | undefined => serverClock?.offsetMs;

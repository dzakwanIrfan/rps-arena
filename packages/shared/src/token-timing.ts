// Shared by both zones: the client refreshes the player token and the server refreshes the rps-backend token.
export const DEFAULT_REFRESH_RATIO = 0.8;

// Refresh once `ratio` of the token lifetime has passed, well before `exp`, so in-flight requests never carry a dead token.
export function refreshAtMs(issuedAtMs: number, lifetimeMs: number, ratio = DEFAULT_REFRESH_RATIO): number {
  if (!(ratio > 0 && ratio <= 1)) throw new RangeError(`ratio must be in (0, 1], got ${ratio}`);
  return issuedAtMs + Math.max(0, lifetimeMs) * ratio;
}

export function shouldRefresh(issuedAtMs: number, lifetimeMs: number, nowMs: number, ratio = DEFAULT_REFRESH_RATIO): boolean {
  return nowMs >= refreshAtMs(issuedAtMs, lifetimeMs, ratio);
}

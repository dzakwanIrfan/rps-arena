// SDK calls fail with Axios errors that carry the HTTP status; network and CORS failures have none.
export function httpStatusOf(err: unknown): number | null {
  if (err && typeof err === 'object' && 'response' in err) {
    const status = (err as { response?: { status?: unknown } }).response?.status;
    if (typeof status === 'number') return status;
  }
  return null;
}

export function describeError(err: unknown, action: string): string {
  const status = httpStatusOf(err);
  if (status !== null) return `${action} failed with HTTP ${status}.`;
  return `${action} failed: ${err instanceof Error ? err.message : 'unknown error'}.`;
}

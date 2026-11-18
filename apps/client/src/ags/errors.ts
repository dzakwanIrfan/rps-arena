// SDK calls fail with Axios errors that carry the HTTP status; network and CORS failures have none.
export function httpStatusOf(err: unknown): number | null {
  const status = responseOf(err)?.status;
  return typeof status === 'number' ? status : null;
}

function responseOf(err: unknown): { status?: unknown; data?: unknown } | undefined {
  return err && typeof err === 'object' && 'response' in err ? (err as { response?: { status?: unknown; data?: unknown } }).response : undefined;
}

// AGS error bodies look like { errorCode, errorMessage } (or { message }); both make failures far easier to read.
function agsDetail(err: unknown): string {
  const data = responseOf(err)?.data;
  if (!data || typeof data !== 'object') return '';
  const { errorCode, errorMessage, message } = data as Record<string, unknown>;
  const text = typeof errorMessage === 'string' ? errorMessage : typeof message === 'string' ? message : '';
  const code = typeof errorCode === 'number' || typeof errorCode === 'string' ? `errorCode ${errorCode}` : '';
  return [code, text].filter(Boolean).join(': ');
}

export function describeError(err: unknown, action: string): string {
  const status = httpStatusOf(err);
  if (status !== null) {
    const detail = agsDetail(err);
    return `${action} failed with HTTP ${status}${detail ? ` (${detail})` : ''}.`;
  }
  return `${action} failed: ${err instanceof Error ? err.message : 'unknown error'}.`;
}

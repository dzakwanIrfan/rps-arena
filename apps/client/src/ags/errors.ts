// SDK calls fail with Axios errors that carry the HTTP status; network and CORS failures have none.
export function httpStatusOf(err: unknown): number | null {
  const status = responseOf(err)?.status;
  return typeof status === 'number' ? status : null;
}

function responseOf(err: unknown): { status?: unknown; data?: unknown } | undefined {
  return err && typeof err === 'object' && 'response' in err ? (err as { response?: { status?: unknown; data?: unknown } }).response : undefined;
}

// AGS: the numeric errorCode of an IAM/AGS error body, for branching on a documented code (for example 10255).
export function agsErrorCode(err: unknown): number | null {
  const data = responseOf(err)?.data;
  const code = data && typeof data === 'object' ? (data as Record<string, unknown>).errorCode : undefined;
  return typeof code === 'number' ? code : null;
}

// AGS: OAuth endpoints (/iam/v3/oauth/*) answer { error, error_description } instead of { errorCode, errorMessage }.
export function oauthErrorDescription(err: unknown): string {
  const data = responseOf(err)?.data;
  const text = data && typeof data === 'object' ? (data as Record<string, unknown>).error_description : undefined;
  return typeof text === 'string' ? text : '';
}

// AGS error bodies look like { errorCode, errorMessage } (or { message }, or OAuth's error_description); all of them
// make failures far easier to read.
function agsDetail(err: unknown): string {
  const data = responseOf(err)?.data;
  if (!data || typeof data !== 'object') return '';
  const { errorCode, errorMessage, message, error_description: oauthText } = data as Record<string, unknown>;
  const text =
    typeof errorMessage === 'string' ? errorMessage : typeof message === 'string' ? message : typeof oauthText === 'string' ? oauthText : '';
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

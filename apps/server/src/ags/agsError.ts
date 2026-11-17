// Uniform error for every failed AGS call; safe to log because it never holds headers or request bodies.
export class AgsError extends Error {
  constructor(
    readonly status: number,
    readonly errorCode: string | number | null,
    message: string,
    readonly endpoint: string,
  ) {
    super(message);
    this.name = 'AgsError';
  }
}

// AGS services report failures as { errorCode, errorMessage }; IAM's OAuth endpoints use { error, error_description }.
export async function toAgsError(res: Response, endpoint: string): Promise<AgsError> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON body (gateway error page): status is enough
  }
  const field = (key: string): unknown => (body && typeof body === 'object' ? (body as Record<string, unknown>)[key] : undefined);
  const code = field('errorCode') ?? field('error') ?? null;
  const message = field('errorMessage') ?? field('error_description') ?? field('message') ?? res.statusText;
  return new AgsError(res.status, typeof code === 'string' || typeof code === 'number' ? code : null, String(message), endpoint);
}

export interface TokenClaims {
  sub: string | null;
  lifetimeMs: number;
}

// Reads claims for scheduling and display only. SECURITY: no trust decision happens here; the backend verifies signatures.
export function readClaims(token: string): TokenClaims {
  const part = token.split('.')[1];
  if (!part) throw new Error('Not a JWT');
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  const { iat, exp, sub } = payload;
  if (typeof exp !== 'number' || typeof iat !== 'number') throw new Error('Token lacks iat/exp claims');
  return { sub: typeof sub === 'string' ? sub : null, lifetimeMs: (exp - iat) * 1000 };
}

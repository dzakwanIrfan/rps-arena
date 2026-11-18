import type { RevocationCheck } from '../plugins/auth.js';

// Test double for the IAM revocation list: ready by default, nothing revoked unless listed.
export function fakeRevocations({ tokens = [], users = [], ready = true }: { tokens?: string[]; users?: string[]; ready?: boolean } = {}): RevocationCheck {
  return {
    isReady: () => ready,
    revokedReason: (token, { sub }) => (users.includes(sub) ? 'user' : tokens.includes(token) ? 'token' : null),
  };
}

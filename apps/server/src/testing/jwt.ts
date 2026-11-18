// Test-only: a local key pair standing in for IAM's JWKS, so route tests sign real RS256 player tokens offline.
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWTPayload, type JWTVerifyGetKey } from 'jose';

export interface TestSigner {
  getKey: JWTVerifyGetKey;
  sign(claims: JWTPayload, options?: { key?: CryptoKey; exp?: string | number }): Promise<string>;
  foreignKey: CryptoKey;
}

export async function createTestSigner(): Promise<TestSigner> {
  const trusted = await generateKeyPair('RS256');
  const foreignKey = (await generateKeyPair('RS256')).privateKey;
  const jwk = { ...(await exportJWK(trusted.publicKey)), kid: 'test-key', use: 'sig' };
  return {
    getKey: createLocalJWKSet({ keys: [jwk] }),
    foreignKey,
    sign: (claims, { key = trusted.privateKey, exp = '5m' } = {}) =>
      new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'test-key' }).setIssuedAt().setExpirationTime(exp).sign(key),
  };
}

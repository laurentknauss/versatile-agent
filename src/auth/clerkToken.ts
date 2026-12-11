import { createPublicKey, type JsonWebKeyInput } from 'node:crypto';
import { verifyToken } from '@clerk/backend';

const MAX_TOKEN_LENGTH = 16_384;
const JWKS_CACHE_MS = 60_000;

/** Public, trusted server configuration; neither value comes from a request. */
export interface ClerkTokenConfig {
  issuer: string;
  authorizedParties: string[];
}

type ClerkKey = JsonWebKeyInput['key'] & { kid?: string; kty?: string; alg?: string; use?: string };

/** A JWKS failure is not an invalid session: callers should report 503, not 401. */
export class ClerkKeysUnavailableError extends Error {
  constructor() {
    super('Clerk signing keys are temporarily unavailable');
    this.name = 'ClerkKeysUnavailableError';
  }
}

function validConfig(config: ClerkTokenConfig): void {
  const url = new URL(config.issuer);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    config.issuer.endsWith('/') ||
    config.authorizedParties.length === 0
  ) {
    throw new Error('Invalid Clerk issuer or authorized parties');
  }
  for (const party of config.authorizedParties) {
    const origin = new URL(party);
    if (
      origin.origin !== party ||
      (origin.protocol !== 'https:' &&
        !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname)))
    ) {
      throw new Error('Invalid Clerk authorized party');
    }
  }
}

/**
 * Verifies Clerk session tokens against this instance's public signing keys.
 * Only the verified subject is returned; credentials are never logged.
 */
export function createClerkTokenVerifier(config: ClerkTokenConfig) {
  validConfig(config);
  let cached: { expiresAt: number; keys: ClerkKey[] } | undefined;
  let pending: Promise<ClerkKey[]> | undefined;

  async function signingKeys(): Promise<ClerkKey[]> {
    if (cached && Date.now() < cached.expiresAt) return cached.keys;
    pending ??= (async () => {
      try {
        const response = await fetch(`${config.issuer}/.well-known/jwks.json`, {
          signal: AbortSignal.timeout(5_000),
          redirect: 'error',
        });
        if (!response.ok) throw new Error('JWKS unavailable');
        const data: unknown = await response.json();
        if (!data || typeof data !== 'object' || !('keys' in data) || !Array.isArray(data.keys)) {
          throw new Error('Invalid JWKS');
        }
        const keys = data.keys.filter(
          (key: unknown): key is ClerkKey =>
            !!key &&
            typeof key === 'object' &&
            'kid' in key &&
            typeof key.kid === 'string' &&
            'kty' in key &&
            key.kty === 'RSA'
        );
        if (keys.length === 0 || keys.length > 20) throw new Error('Invalid JWKS keys');
        cached = { keys, expiresAt: Date.now() + JWKS_CACHE_MS };
        return keys;
      } catch {
        throw new ClerkKeysUnavailableError();
      }
    })().finally(() => {
      pending = undefined;
    });
    return pending;
  }

  return async function verifyClerkSession(token: string): Promise<string | null> {
    if (!token || token.length > MAX_TOKEN_LENGTH) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    let header: { kid?: unknown; alg?: unknown; typ?: unknown };
    try {
      header = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
    if (
      !header ||
      header.alg !== 'RS256' ||
      header.typ !== 'JWT' ||
      typeof header.kid !== 'string' ||
      header.kid.length === 0 ||
      header.kid.length > 256
    ) {
      return null;
    }

    const key = (await signingKeys()).find(
      (candidate) =>
        candidate.kid === header.kid &&
        (!candidate.alg || candidate.alg === 'RS256') &&
        (!candidate.use || candidate.use === 'sig')
    );
    if (!key) return null;
    try {
      const jwtKey = createPublicKey({ key, format: 'jwk' }).export({
        type: 'spki',
        format: 'pem',
      });
      const claims = await verifyToken(token, {
        jwtKey,
        issuer: config.issuer,
        authorizedParties: config.authorizedParties,
      });
      return typeof claims.sub === 'string' && claims.sub.trim() ? claims.sub : null;
    } catch {
      return null;
    }
  };
}

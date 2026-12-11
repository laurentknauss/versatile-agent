import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ClerkKeysUnavailableError, createClerkTokenVerifier } from './clerkToken';

const issuer = 'https://example.clerk.accounts.dev';
const origin = 'http://localhost:3000';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
const now = Math.floor(Date.now() / 1000);

function makeToken(overrides: Record<string, unknown> = {}): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'test-key', cat: 'cl_B7d4PD111AAA' });
  const payload = encode({
    iss: issuer,
    sub: 'user_A',
    azp: origin,
    iat: now,
    nbf: now - 10,
    exp: now + 60,
    ...overrides,
  });
  const message = `${header}.${payload}`;
  return `${message}.${sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url')}`;
}

function mockKeys() {
  const fetchMock = vi.fn(async () => Response.json({ keys: [jwk] }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('Clerk session verification', () => {
  it('accepts valid signed identities and caches the signing keys', async () => {
    const fetchMock = mockKeys();
    const verify = createClerkTokenVerifier({ issuer, authorizedParties: [origin] });
    expect(await verify(makeToken())).toBe('user_A');
    expect(await verify(makeToken({ sub: 'user_B' }))).toBe('user_B');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects forged, expired, wrongly issued and wrongly originated tokens', async () => {
    mockKeys();
    const verify = createClerkTokenVerifier({ issuer, authorizedParties: [origin] });
    const token = makeToken();
    const [head, body, signature] = token.split('.') as [string, string, string];
    const altered = `${head}.${body}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    expect(await verify(altered)).toBeNull();
    expect(await verify(makeToken({ exp: now - 120, iat: now - 180 }))).toBeNull();
    expect(await verify(makeToken({ iss: 'https://other.example' }))).toBeNull();
    expect(await verify(makeToken({ azp: 'https://other.example' }))).toBeNull();
    expect(await verify(makeToken({ sub: '' }))).toBeNull();
    expect(await verify('not-a-token')).toBeNull();
  });

  it('does not accept unconfigured issuers or origins', () => {
    expect(() =>
      createClerkTokenVerifier({ issuer: 'http://example.com', authorizedParties: [origin] })
    ).toThrow();
    expect(() => createClerkTokenVerifier({ issuer, authorizedParties: [] })).toThrow();
    expect(() =>
      createClerkTokenVerifier({ issuer, authorizedParties: ['http://example.com'] })
    ).toThrow();
  });

  it('fails closed when signing keys are unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 503 }))
    );
    const verify = createClerkTokenVerifier({ issuer, authorizedParties: [origin] });
    await expect(verify(makeToken())).rejects.toBeInstanceOf(ClerkKeysUnavailableError);
  });
});

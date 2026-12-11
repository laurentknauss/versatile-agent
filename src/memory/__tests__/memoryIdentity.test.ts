import { describe, expect, it } from 'vitest';

import { resolveMemoryUserId } from '../memoryIdentity';

const authenticated = { MEMORY_IDENTITY_MODE: 'authenticated' };

describe('resolveMemoryUserId', () => {
  it.each([{}, { MEMORY_IDENTITY_MODE: 'local' }])(
    'uses the shared local namespace and ignores all caller identities: %o',
    (env) => {
      expect(resolveMemoryUserId({ userId: 'alice', langgraph_auth_user_id: 'bob' }, env)).toBe(
        'default'
      );
      expect(resolveMemoryUserId(undefined, env)).toBe('default');
    }
  );

  it('uses only the server-stamped identity in authenticated mode', () => {
    expect(
      resolveMemoryUserId({ userId: 'bob', langgraph_auth_user_id: 'alice' }, authenticated)
    ).toBe('alice');
  });

  it.each([
    undefined,
    null,
    '',
    ' ',
    ' alice',
    'alice ',
    'alice\nbob',
    42,
    {},
    'default',
    'x'.repeat(257),
  ])('rejects absent or malformed authenticated identity: %o', (identity) => {
    expect(() =>
      resolveMemoryUserId({ userId: 'bob', langgraph_auth_user_id: identity }, authenticated)
    ).toThrow('Valid authenticated identity required');
  });

  it.each(['', 'auth', 'LOCAL', 'authenticated '])('rejects invalid mode %s', (mode) => {
    expect(() => resolveMemoryUserId({}, { MEMORY_IDENTITY_MODE: mode })).toThrow(
      'Invalid MEMORY_IDENTITY_MODE'
    );
  });
});

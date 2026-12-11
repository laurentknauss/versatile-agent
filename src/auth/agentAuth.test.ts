import { describe, expect, it } from 'vitest';

import { createAgentAuth } from './agentAuth';
import { ClerkKeysUnavailableError } from './clerkToken';

describe('Agent Server authentication and policies', () => {
  const auth = createAgentAuth(async (token) => {
    if (token === 'unavailable') throw new ClerkKeysUnavailableError();
    return token === 'valid' ? 'user_A' : null;
  });
  const authenticate = auth['~handlerCache'].authenticate!;
  const handlers = auth['~handlerCache'].callbacks!;
  const user = { identity: 'user_A', is_authenticated: true, display_name: 'A', permissions: [] };

  it('rejects anonymous, invalid and unavailable sessions', async () => {
    await expect(authenticate(new Request('http://localhost'))).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      authenticate(
        new Request('http://localhost', { headers: { Authorization: 'Bearer invalid' } })
      )
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      authenticate(
        new Request('http://localhost', { headers: { Authorization: 'Bearer unavailable' } })
      )
    ).rejects.toMatchObject({ status: 503 });
    await expect(
      authenticate(new Request('http://localhost', { headers: { Authorization: 'Bearer valid' } }))
    ).resolves.toMatchObject({ identity: 'user_A' });
  });

  it('replaces a forged owner and filters existing threads by verified identity', async () => {
    const value = { metadata: { owner: 'user_B', note: 'kept' } };
    const filter = await handlers.threads!({
      event: 'threads:create',
      resource: 'threads',
      action: 'create',
      user,
      permissions: [],
      value,
    });
    expect(value.metadata).toEqual({ owner: 'user_A', note: 'kept' });
    expect(filter).toEqual({ owner: 'user_A' });
  });

  it('denies implicit thread creation, threadless runs and unsupported resources', async () => {
    const context = { user, permissions: [] };
    expect(
      await handlers.threads!({
        ...context,
        event: 'threads:create_run',
        resource: 'threads',
        action: 'create_run',
        value: {
          thread_id: undefined,
          assistant_id: 'agent',
          run_id: 'run',
          status: null,
          kwargs: {},
        },
      })
    ).toBe(false);
    expect(
      await handlers.threads!({
        ...context,
        event: 'threads:create_run',
        resource: 'threads',
        action: 'create_run',
        value: {
          thread_id: 'thread',
          if_not_exists: 'create',
          assistant_id: 'agent',
          run_id: 'run',
          status: null,
          kwargs: {},
        },
      })
    ).toBe(false);
    expect(
      await handlers['*']!({
        ...context,
        event: 'store:search',
        resource: 'store',
        action: 'search',
        value: {},
      })
    ).toBe(false);
  });
});

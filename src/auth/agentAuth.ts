import { Auth, HTTPException } from '@langchain/langgraph-sdk/auth';

import { ClerkKeysUnavailableError } from './clerkToken';

type VerifySession = (token: string) => Promise<string | null>;

/**
 * Authentication and restrictive resource authorization for a Clerk-enabled
 * Agent Server. This module must be loaded by the server's `auth.path`; passing
 * client-supplied identity fields to a graph without this boundary is unsafe.
 */
export function createAgentAuth(verifySession: VerifySession) {
  const auth = new Auth().authenticate(async (request) => {
    const authorization = request.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) {
      throw new HTTPException(401, { message: 'Authentication required' });
    }

    let identity: string | null;
    try {
      identity = await verifySession(authorization.slice('Bearer '.length));
    } catch (error) {
      if (error instanceof ClerkKeysUnavailableError) {
        throw new HTTPException(503, { message: 'Authentication service unavailable' });
      }
      throw new HTTPException(401, { message: 'Invalid authentication' });
    }
    if (!identity) throw new HTTPException(401, { message: 'Invalid authentication' });
    return { identity, permissions: [] };
  });

  auth.on('threads', ({ action, user, value }) => {
    if (action === 'create') {
      // Never accept a client-selected owner or silently reuse an existing thread.
      if (value.if_exists === 'do_nothing') return false;
      value.metadata = { ...(value.metadata ?? {}), owner: user.identity };
    } else if (action === 'update') {
      if (value.metadata) value.metadata.owner = user.identity;
    } else if (action === 'create_run') {
      // Threadless runs and implicit thread creation are not authorized here.
      if (!value.thread_id || value.if_not_exists === 'create') return false;
    } else if (action !== 'read' && action !== 'search' && action !== 'delete') {
      return false;
    }
    return { owner: user.identity };
  });

  // The built-in graph must be discoverable, but users cannot alter assistants.
  auth.on('assistants', ({ action }) => action === 'read' || action === 'search');
  // Store and cron APIs, and any future resource, are denied until reviewed.
  auth.on('*', () => false);
  return auth;
}

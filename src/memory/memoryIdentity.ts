import { DEFAULT_USER } from './memoryStore';

/**
 * Local demo is deliberately shared, regardless of caller-provided identity.
 * Set MEMORY_IDENTITY_MODE=authenticated only when Agent Server has the Clerk
 * auth.path enabled: without that boundary langgraph_auth_user_id is forgeable.
 * The installed server stamps this field after authentication; it is not itself
 * proof of authentication when calling the graph or an unprotected server.
 */
export function resolveMemoryUserId(
  configurable: Record<string, unknown> | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env
): string {
  const mode = env.MEMORY_IDENTITY_MODE;
  if (mode === undefined || mode === 'local') return DEFAULT_USER;
  if (mode !== 'authenticated') {
    throw new Error('Invalid MEMORY_IDENTITY_MODE: expected local or authenticated');
  }

  const identity = configurable?.langgraph_auth_user_id;
  // Never normalize an identity into another namespace; reserve the shared one.
  if (
    typeof identity !== 'string' ||
    identity.length === 0 ||
    identity.length > 256 ||
    /\s/u.test(identity) ||
    Array.from(identity).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
    identity === DEFAULT_USER
  ) {
    throw new Error('Valid authenticated identity required for long-term memory');
  }
  return identity;
}

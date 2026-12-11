import { createAgentAuth } from './agentAuth';
import { createClerkTokenVerifier } from './clerkToken';

// This module is not enabled in langgraph.json yet. An authenticated server
// must explicitly supply both settings and load this module as its auth.path.
const issuer = process.env.CLERK_ISSUER_URL?.trim();
const authorizedParties = (process.env.CLERK_AUTHORIZED_PARTIES ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

if (!issuer || authorizedParties.length === 0) {
  throw new Error('CLERK_ISSUER_URL and CLERK_AUTHORIZED_PARTIES are required');
}

export const auth = createAgentAuth(createClerkTokenVerifier({ issuer, authorizedParties }));

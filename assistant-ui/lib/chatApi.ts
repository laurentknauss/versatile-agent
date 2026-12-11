import { Client } from '@langchain/langgraph-sdk';

// x-chat-account is a stale-tab guard, never proof of identity. The server
// obtains the actual session token from Clerk on every request.
export const createClient = (userId: string) =>
  new Client({
    apiUrl: typeof window === 'undefined' ? '/api' : new URL('/api', window.location.href).href,
    apiKey: null,
    defaultHeaders: { 'x-chat-account': userId },
  });

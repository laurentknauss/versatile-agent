import type { NextRequest } from 'next/server';
import { apiError, apiSession, privateHeaders } from '../../../lib/api-session';

export const runtime = 'nodejs';

// Local development uses the isolated local Agent Server. A deployed frontend
// must explicitly name its remote Agent Server; never reuse a remote URL from
// the developer's .env.local.
const agent =
  process.env.NODE_ENV === 'production'
    ? process.env.LANGGRAPH_API_URL?.replace(/\/+$/, '')
    : 'http://127.0.0.1:8125';
if (!agent) throw new Error('LANGGRAPH_API_URL is required in production');
const thread = '/threads/[0-9a-f-]{36}';
const chatRoutes: Record<string, RegExp> = {
  GET: new RegExp(`^${thread}(?:/state|/runs/[0-9a-f-]{36}/stream)?$`, 'i'),
  POST: new RegExp(`^(?:/threads(?:/search)?|${thread}/runs/stream)$`, 'i'),
  PATCH: new RegExp(`^${thread}$`, 'i'),
  DELETE: new RegExp(`^${thread}$`, 'i'),
};

async function handleRequest(req: NextRequest) {
  const session = await apiSession(req);
  if (session instanceof Response) return session;
  const path = req.nextUrl.pathname.slice('/api'.length);
  if (!chatRoutes[req.method]?.test(path)) return apiError('Route non disponible.', 404);
  const token = await session.getToken();
  if (!token) return apiError('Session expirée.', 401);
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  for (const name of ['content-type', 'accept', 'last-event-id']) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    const res = await fetch(`${agent}${path}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body: ['POST', 'PATCH'].includes(req.method) ? await req.text() : undefined,
      cache: 'no-store',
      redirect: 'error',
      signal: req.signal,
    });
    const outgoing = new Headers(privateHeaders);
    for (const name of ['content-type', 'content-location', 'location']) {
      const value = res.headers.get(name);
      if (value) outgoing.set(name, value);
    }
    return new Response(res.body, { status: res.status, headers: outgoing });
  } catch {
    return req.signal.aborted
      ? new Response(null, { status: 499 })
      : apiError('Agent local injoignable.', 502);
  }
}

export {
  handleRequest as GET,
  handleRequest as POST,
  handleRequest as PATCH,
  handleRequest as DELETE,
};

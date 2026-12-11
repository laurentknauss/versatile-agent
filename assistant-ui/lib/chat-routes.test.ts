import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST as proxy } from '../app/api/[..._path]/route';
import { POST as upload } from '../app/api/upload/route';
import { POST as hotels } from '../app/api/hotels/route';

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock('@clerk/nextjs/server', () => ({ auth }));
const upstream = vi.fn();
const request = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost:3000/api/${path}`, { method: 'POST', headers, body: '{}' });
const session = { isAuthenticated: true, userId: 'user_A', getToken: async () => 'session-A' };
beforeEach(() => {
  vi.stubGlobal('fetch', upstream);
  vi.stubEnv('HOTEL_SEARCH_LOCAL', 'true');
  vi.stubEnv('NODE_ENV', 'development');
  auth.mockResolvedValue(session);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  ['threads', proxy],
  ['upload', upload],
  ['hotels', hotels],
] as const)('anonymous /api/%s returns 401 before I/O', async (path, handler) => {
  auth.mockResolvedValue({ isAuthenticated: false });
  const req = request(path);
  expect((await handler(req)).status).toBe(401);
  expect(req.bodyUsed).toBe(false);
  expect(upstream).not.toHaveBeenCalled();
});
it('rejects a different origin or an obsolete account before proxying', async () => {
  expect((await proxy(request('threads', { origin: 'https://elsewhere.example' }))).status).toBe(
    403
  );
  expect((await proxy(request('threads', { 'x-chat-account': 'user_B' }))).status).toBe(409);
  expect(upstream).not.toHaveBeenCalled();
});
it('does not forward anything without a session token or outside the chat routes', async () => {
  expect((await proxy(request('store/items'))).status).toBe(404);
  auth.mockResolvedValue({ ...session, getToken: async () => null });
  expect((await proxy(request('threads'))).status).toBe(401);
  expect(upstream).not.toHaveBeenCalled();
});
it('forwards classic streaming to the local agent with the server token only', async () => {
  const path = 'threads/00000000-0000-4000-8000-000000000001/runs/stream';
  upstream.mockResolvedValue(
    new Response('data: ok\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
  );
  const res = await proxy(
    request(path, {
      authorization: 'client',
      cookie: 'private',
      'x-api-key': 'client-key',
      'content-type': 'application/json',
    })
  );
  const [url, options] = upstream.mock.calls[0]!;
  expect(url).toBe(`http://127.0.0.1:8125/${path}`);
  expect(Object.fromEntries(options.headers)).toEqual({
    authorization: 'Bearer session-A',
    'content-type': 'application/json',
  });
  expect(res.headers.get('cache-control')).toContain('no-store');
  expect(res.headers.get('content-type')).toBe('text/event-stream');
  expect(await res.text()).toBe('data: ok\n\n');
});

import { spawn, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Opt in, like the other integration suite: this starts a real local Agent Server
// whose `auth.path` is the project's own `src/auth/langgraphAuth.ts`. Only the
// JWKS endpoint is simulated (ephemeral key, no Clerk account), and the graph is
// a two-node stub: no LLM, no MongoDB, no project .env.
// RUN_AGENT_AUTH_INTEGRATION=1 pnpm exec vitest run src/auth/langgraphAuth.integration.test.ts
const enabled = process.env.RUN_AGENT_AUTH_INTEGRATION === '1';
const root = process.cwd();
const cli = path.resolve(root, 'node_modules/@langchain/langgraph-cli/dist/cli/cli.mjs');
const realAuth = path.resolve(root, 'src/auth/langgraphAuth.ts');

const issuer = 'https://mock-clerk.example';
const origin = 'http://localhost:3000';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = createServer();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const address = socket.address();
      if (!address || typeof address === 'string') return reject(new Error('No test port'));
      const port = address.port;
      socket.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

describe('langgraphAuth activated through auth.path', () => {
  it('refuses to load when the Clerk settings are missing', async () => {
    vi.resetModules();
    vi.stubEnv('CLERK_ISSUER_URL', '');
    vi.stubEnv('CLERK_AUTHORIZED_PARTIES', '');
    await expect(import('./langgraphAuth')).rejects.toThrow(
      'CLERK_ISSUER_URL and CLERK_AUTHORIZED_PARTIES are required'
    );
    vi.unstubAllEnvs();
    vi.resetModules();
  });
});

describe.skipIf(!enabled)('Agent Server with the project auth module', () => {
  let dir = '';
  let server: ChildProcess | undefined;
  let logs = '';
  let base = '';
  let threadA = '';
  let threadB = '';
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

  function token(user: 'A' | 'B', claims: Record<string, unknown> = {}): string {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const content = `${encode({
      alg: 'RS256',
      typ: 'JWT',
      kid: 'local-test-key',
      cat: 'cl_B7d4PD111AAA',
    })}.${encode({
      iss: issuer,
      sub: `user_${user}`,
      azp: origin,
      iat: now,
      nbf: now - 10,
      exp: now + 60,
      ...claims,
    })}`;
    return `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
  }

  type Thread = { thread_id: string; metadata: { owner: string } };

  async function request<T = unknown>(
    user: 'A' | 'B' | null,
    method: string,
    route: string,
    body?: unknown,
    overrideToken?: string
  ) {
    const response = await fetch(`${base}${route}`, {
      method,
      headers: {
        ...(overrideToken !== undefined
          ? { Authorization: `Bearer ${overrideToken}` }
          : user
            ? { Authorization: `Bearer ${token(user)}` }
            : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(8_000),
    });
    const text = await response.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: response.status, data: data as T };
  }

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'versatile-authpath-test-'));
    await symlink(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    await writeFile(
      path.join(dir, 'langgraph.json'),
      JSON.stringify({
        graphs: { agent: './graph.mjs:graph' },
        // The point of this suite: the production auth module, loaded the way a
        // deployed server loads it. Studio's header shortcut stays off.
        auth: { path: './auth.mjs:auth', disable_studio_auth: true },
      })
    );
    await writeFile(
      path.join(dir, 'jwks.json'),
      JSON.stringify({
        keys: [
          {
            ...publicKey.export({ format: 'jwk' }),
            kid: 'local-test-key',
            alg: 'RS256',
            use: 'sig',
          },
        ],
      })
    );

    // Only the key endpoint is simulated: the module under test is the real one.
    await writeFile(
      path.join(dir, 'auth.mjs'),
      `
      import { readFile } from 'node:fs/promises';
      const jwks = JSON.parse(await readFile(new URL('./jwks.json', import.meta.url), 'utf8'));
      const originalFetch = globalThis.fetch;
      globalThis.fetch = (url, options) => String(url) === '${issuer}/.well-known/jwks.json'
        ? Promise.resolve(Response.json(jwks)) : originalFetch(url, options);
      const { auth } = await import(${JSON.stringify(pathToFileURL(realAuth).href)});
      export { auth };
    `
    );
    await writeFile(
      path.join(dir, 'graph.mjs'),
      `
      import { StateGraph, MessagesAnnotation, START, END, getConfig } from '@langchain/langgraph';
      import { AIMessage } from '@langchain/core/messages';
      export const graph = new StateGraph(MessagesAnnotation)
        .addNode('respond', () => ({ messages: [new AIMessage('Réponse locale: ' + getConfig().configurable.langgraph_auth_user_id)] }))
        .addEdge(START, 'respond').addEdge('respond', END).compile();
    `
    );

    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    server = spawn(
      process.execPath,
      [
        cli,
        'dev',
        '--config',
        dir,
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '--no-browser',
        '--no-reload',
      ],
      {
        cwd: dir,
        detached: true,
        env: {
          PATH: process.env.PATH ?? '',
          HOME: dir,
          NODE_ENV: 'test',
          BROWSER: 'none',
          LANGGRAPH_CLI_NO_ANALYTICS: '1',
          LANGSMITH_TRACING: 'false',
          LANGCHAIN_TRACING_V2: 'false',
          CLERK_ISSUER_URL: issuer,
          CLERK_AUTHORIZED_PARTIES: origin,
          // Memory stays in its documented shared demo mode.
          MEMORY_IDENTITY_MODE: 'local',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    server.stdout?.on('data', (chunk) => {
      logs += String(chunk);
    });
    server.stderr?.on('data', (chunk) => {
      logs += String(chunk);
    });
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      if (server.exitCode !== null) throw new Error(`Test server exited:\n${logs}`);
      try {
        await fetch(`${base}/ok`, { signal: AbortSignal.timeout(500) });
        return;
      } catch {
        /* starting */
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`Test server did not start:\n${logs}`);
  }, 30_000);

  afterAll(async () => {
    if (server?.pid) {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        /* already stopped */
      }
      await Promise.race([
        new Promise<void>((resolve) => server!.once('close', () => resolve())),
        new Promise<void>((resolve) => setTimeout(resolve, 4_000)),
      ]);
      try {
        process.kill(-server.pid, 'SIGKILL');
      } catch {
        /* already stopped */
      }
    }
    if (dir) await rm(dir, { recursive: true, force: true }); // only our mkdtemp fixture
  }, 10_000);

  it('loads the real auth module and keeps the anonymous surface closed', async () => {
    expect(logs).toContain('Loading auth');
    // /info stays public (the server skips auth there on purpose).
    expect((await request(null, 'GET', '/info')).status).toBe(200);
    expect((await request(null, 'POST', '/threads', {})).status).toBe(401);
    expect((await request(null, 'POST', '/threads/search', {})).status).toBe(401);
    expect((await request(null, 'POST', '/threads/count', {})).status).toBe(401);
    expect(
      (await request(null, 'GET', '/threads/01a26444-cc14-715e-9354-2fcb89f59514/state')).status
    ).toBe(401);
  });

  it('rejects forged, expired and wrongly issued session tokens', async () => {
    const valid = token('A');
    const [header, payload, signature] = valid.split('.') as [string, string, string];
    const tampered = `${header}.${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    const expired = Math.floor(Date.now() / 1000) - 120;
    for (const badToken of [
      'invalid',
      tampered,
      token('A', { exp: expired, iat: expired - 60 }),
      token('A', { iss: 'https://wrong.example' }),
      token('A', { azp: 'https://wrong.example' }),
      token('A', { sub: '' }),
    ]) {
      expect((await request(null, 'POST', '/threads', {}, badToken)).status).toBe(401);
    }
  });

  it('isolates conversations between the two verified identities', async () => {
    const a = await request<Thread>('A', 'POST', '/threads', { metadata: { owner: 'user_B' } });
    const b = await request<Thread>('B', 'POST', '/threads', { metadata: { owner: 'user_A' } });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.data.metadata.owner).toBe('user_A');
    expect(b.data.metadata.owner).toBe('user_B');
    threadA = a.data.thread_id;
    threadB = b.data.thread_id;

    const run = await request<{ run_id: string }>('A', 'POST', `/threads/${threadA}/runs`, {
      assistant_id: 'agent',
      input: { messages: [{ type: 'human', content: 'Bonjour A' }] },
    });
    expect(run.status).toBe(200);
    await request('A', 'GET', `/threads/${threadA}/runs/${run.data.run_id}/join`);

    const state = await request('A', 'GET', `/threads/${threadA}/state`);
    expect(JSON.stringify(state.data)).toContain('Réponse locale: user_A');

    expect((await request('B', 'GET', `/threads/${threadA}`)).status).toBe(404);
    expect((await request('B', 'GET', `/threads/${threadA}/state`)).status).toBe(404);
    expect((await request('B', 'DELETE', `/threads/${threadA}`)).status).toBe(404);

    const listed = await request<Thread[]>('B', 'POST', '/threads/search', {});
    expect(listed.data.map((thread: { thread_id: string }) => thread.thread_id)).toEqual([threadB]);
  });
});

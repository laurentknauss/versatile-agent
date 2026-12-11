import { spawn, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Opt in: this starts a real local Agent Server in an isolated temporary directory.
// No project .env, Atlas connection, real LLM, or Clerk account is used.
// Clerk-compatible signed JWTs use an ephemeral key and a mocked JWKS endpoint.
// RUN_AGENT_AUTH_INTEGRATION=1 pnpm exec vitest run src/auth/agentAuth.integration.test.ts
const enabled = process.env.RUN_AGENT_AUTH_INTEGRATION === '1';
const root = process.cwd();
const cli = path.resolve(root, 'node_modules/@langchain/langgraph-cli/dist/cli/cli.mjs');
const policy = path.resolve(root, 'src/auth/agentAuth.ts');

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

describe.skipIf(!enabled)('Agent Server: isolation des conversations', () => {
  let dir = '';
  let server: ChildProcess | undefined;
  let logs = '';
  let base = '';
  let threadA = '';
  let threadB = '';
  let runA = '';
  let runB = '';
  const issuer = 'https://mock-clerk.example';
  const origin = 'http://localhost:3000';
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

  function token(user: 'A' | 'B', claims: Record<string, unknown> = {}): string {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const header = encode({
      alg: 'RS256',
      typ: 'JWT',
      kid: 'local-test-key',
      cat: 'cl_B7d4PD111AAA',
    });
    const payload = encode({
      iss: issuer,
      sub: `user_${user}`,
      azp: origin,
      iat: now,
      nbf: now - 10,
      exp: now + 60,
      ...claims,
    });
    const content = `${header}.${payload}`;
    return `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
  }

  type Thread = { thread_id: string; metadata: { owner: string } };
  type Run = { run_id: string };

  async function request<T = unknown>(
    user: 'A' | 'B' | null,
    method: string,
    route: string,
    body?: unknown,
    overrideToken?: string,
    extraHeaders: Record<string, string> = {}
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
        ...extraHeaders,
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
    dir = await mkdtemp(path.join(tmpdir(), 'versatile-auth-test-'));
    await symlink(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    await writeFile(
      path.join(dir, 'langgraph.json'),
      JSON.stringify({
        graphs: { agent: './graph.mjs:graph' },
        // The local JS server otherwise trusts x-auth-scheme: langsmith as Studio.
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
    const verifier = path.resolve(root, 'src/auth/clerkToken.ts');
    await writeFile(
      path.join(dir, 'auth.mjs'),
      `
      import { readFile } from 'node:fs/promises';
      import { createAgentAuth } from ${JSON.stringify(pathToFileURL(policy).href)};
      import { createClerkTokenVerifier } from ${JSON.stringify(pathToFileURL(verifier).href)};
      const jwks = JSON.parse(await readFile(new URL('./jwks.json', import.meta.url), 'utf8'));
      const originalFetch = globalThis.fetch;
      globalThis.fetch = (url, options) => String(url) === '${issuer}/.well-known/jwks.json'
        ? Promise.resolve(Response.json(jwks)) : originalFetch(url, options);
      export const auth = createAgentAuth(createClerkTokenVerifier({
        issuer: '${issuer}', authorizedParties: ['${origin}'],
      }));
    `
    );
    await writeFile(
      path.join(dir, 'graph.mjs'),
      `
      import { StateGraph, MessagesAnnotation, START, END, getConfig } from '@langchain/langgraph';
      import { AIMessage } from '@langchain/core/messages';
      export const graph = new StateGraph(MessagesAnnotation)
        .addNode('respond', async (state) => {
          if (state.messages.some(message => String(message.content).includes('TEST-STREAM-ACTIF'))) {
            await new Promise(resolve => setTimeout(resolve, 1200));
          }
          return { messages: [new AIMessage('Réponse locale: ' + getConfig().configurable.langgraph_auth_user_id)] };
        })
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

  it('refuse les jetons absents, invalides, expirés ou falsifiés', async () => {
    expect((await request(null, 'POST', '/threads', {})).status).toBe(401);
    expect(
      (await request(null, 'POST', '/threads', {}, undefined, { 'x-auth-scheme': 'langsmith' }))
        .status
    ).toBe(401);
    const valid = token('A');
    const [header, payload, signature] = valid.split('.') as [string, string, string];
    const tampered = `${header}.${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    const expired = Math.floor(Date.now() / 1000) - 120;
    const badTokens = [
      'invalid',
      tampered,
      token('A', { exp: expired, iat: expired - 60 }),
      token('A', { iss: 'https://wrong.example' }),
      token('A', { azp: 'https://wrong.example' }),
      token('A', { sub: '' }),
    ];
    for (const badToken of badTokens) {
      expect((await request(null, 'POST', '/threads', {}, badToken)).status).toBe(401);
    }
  });

  it('crée un thread par identité et remplace un propriétaire falsifié', async () => {
    const a = await request<Thread>('A', 'POST', '/threads', {
      metadata: { owner: 'user_B', label: 'A' },
    });
    const b = await request<Thread>('B', 'POST', '/threads', {
      metadata: { owner: 'user_A', label: 'B' },
    });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.data.metadata.owner).toBe('user_A');
    expect(b.data.metadata.owner).toBe('user_B');
    threadA = a.data.thread_id;
    threadB = b.data.thread_id;
  });

  it('filtre la recherche et le comptage, même avec un propriétaire falsifié', async () => {
    for (const [user, own, other] of [
      ['A', threadA, threadB],
      ['B', threadB, threadA],
    ] as const) {
      const result = await request<Thread[]>(user, 'POST', '/threads/search', {});
      expect(result.status).toBe(200);
      expect(result.data.map((thread: { thread_id: string }) => thread.thread_id)).toEqual([own]);
      expect((await request(user, 'POST', '/threads/count', {})).data).toBe(1);
      const forged = await request(user, 'POST', '/threads/search', { ids: [other] });
      expect(forged.status).toBe(200);
      expect(forged.data).toEqual([]);
    }
  });

  it('autorise les runs et la lecture de ses propres conversations', async () => {
    for (const [user, thread] of [
      ['A', threadA],
      ['B', threadB],
    ] as const) {
      const response = await request<Run>(user, 'POST', `/threads/${thread}/runs`, {
        assistant_id: 'agent',
        input: { messages: [{ type: 'human', content: `Bonjour ${user}` }] },
        config: { configurable: { langgraph_auth_user_id: user === 'A' ? 'user_B' : 'user_A' } },
      });
      expect(response.status).toBe(200);
      if (user === 'A') runA = response.data.run_id;
      else runB = response.data.run_id;
      expect(
        (await request(user, 'GET', `/threads/${thread}/runs/${response.data.run_id}/join`)).status
      ).toBe(200);
      const state = await request(user, 'GET', `/threads/${thread}/state`);
      expect(state.status).toBe(200);
      expect(JSON.stringify(state.data)).toContain(`Bonjour ${user}`);
      expect(JSON.stringify(state.data)).toContain(`Réponse locale: user_${user}`);
    }
  });

  it('diffuse les réponses en streaming pour le propriétaire', async () => {
    for (const [user, thread] of [
      ['A', threadA],
      ['B', threadB],
    ] as const) {
      const result = await request(user, 'POST', `/threads/${thread}/runs/stream`, {
        assistant_id: 'agent',
        input: { messages: [{ type: 'human', content: `Streaming ${user}` }] },
        stream_mode: ['values'],
      });
      expect(result.status).toBe(200);
      expect(result.data).toContain('event: values');
      expect(result.data).toContain(`Réponse locale: user_${user}`);
    }
  });

  it('refuse les lectures, modifications, copies et runs croisés dans les deux sens', async () => {
    for (const [user, other, run] of [
      ['A', threadB, runB],
      ['B', threadA, runA],
    ] as const) {
      const checks: Array<[string, string, unknown?]> = [
        ['GET', `/threads/${other}`],
        ['GET', `/threads/${other}/state`],
        ['GET', `/threads/${other}/history`],
        ['POST', `/threads/${other}/history`, {}],
        ['POST', `/threads/${other}/state/checkpoint`, {}],
        ['POST', `/threads/${other}/state`, { values: { messages: [] } }],
        ['PATCH', `/threads/${other}`, { metadata: { owner: user === 'A' ? 'user_A' : 'user_B' } }],
        ['DELETE', `/threads/${other}`],
        ['POST', `/threads/${other}/copy`],
        ['POST', `/threads/${other}/runs`, { assistant_id: 'agent', input: { messages: [] } }],
        ['POST', `/threads/${other}/runs/wait`, { assistant_id: 'agent', input: { messages: [] } }],
        [
          'POST',
          `/threads/${other}/runs/stream`,
          { assistant_id: 'agent', input: { messages: [] } },
        ],
        ['GET', `/threads/${other}/runs`],
        ['GET', `/threads/${other}/runs/${run}`],
        ['GET', `/threads/${other}/runs/${run}/join`],
        ['GET', `/threads/${other}/runs/${run}/stream`],
        ['DELETE', `/threads/${other}/runs/${run}`],
        ['POST', `/threads/${other}/runs/${run}/cancel`, {}],
      ];
      for (const [method, route, body] of checks) {
        const result = await request(user, method, route, body);
        expect([403, 404, 409], `${user} ${method} ${route}: ${result.status}`).toContain(
          result.status
        );
      }
    }
  });

  it('ne laisse pas récupérer un run avec une conversation ou une identité différente', async () => {
    for (const [user, own, otherRun] of [
      ['A', threadA, runB],
      ['B', threadB, runA],
    ] as const) {
      for (const suffix of ['', '/join', '/stream']) {
        const result = await request(user, 'GET', `/threads/${own}/runs/${otherRun}${suffix}`);
        expect([403, 404, 409], `${user} run croisé ${suffix}: ${result.status}`).toContain(
          result.status
        );
      }
      // The stateless streaming route may start an empty SSE response before
      // reporting authorization failure. In that case, no foreign data may leak.
      const stateless = await request(user, 'GET', `/runs/${otherRun}/stream`);
      if (stateless.status === 200) {
        expect(stateless.data).toBe('');
      } else {
        expect([403, 404, 409]).toContain(stateless.status);
      }
    }
  });

  it('ne divulgue pas le flux sans thread pendant un run actif', async () => {
    for (const [owner, attacker, thread] of [
      ['A', 'B', threadA],
      ['B', 'A', threadB],
    ] as const) {
      const run = await request<Run>(owner, 'POST', `/threads/${thread}/runs`, {
        assistant_id: 'agent',
        input: { messages: [{ type: 'human', content: 'TEST-STREAM-ACTIF' }] },
        stream_mode: ['values'],
      });
      expect(run.status).toBe(200);
      let status = '';
      const deadline = Date.now() + 4_000;
      while (Date.now() < deadline && status !== 'running') {
        const current = await request<{ status: string }>(
          owner,
          'GET',
          `/threads/${thread}/runs/${run.data.run_id}`
        );
        expect(current.status).toBe(200);
        status = current.data.status;
        if (status !== 'running') await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(status).toBe('running');
      const attempted = await request(attacker, 'GET', `/runs/${run.data.run_id}/stream`);
      if (attempted.status === 200) {
        expect(attempted.data).toBe('');
      } else {
        expect([403, 404, 409]).toContain(attempted.status);
      }
      expect(
        (await request(owner, 'GET', `/threads/${thread}/runs/${run.data.run_id}/join`)).status
      ).toBe(200);
    }
  });

  it("applique la même politique d'accès sur le canal de protocole", async () => {
    const run = await request<Run>('A', 'POST', `/threads/${threadA}/runs`, {
      assistant_id: 'agent',
      input: { messages: [{ type: 'human', content: 'Protocole A' }] },
      stream_mode: ['values'],
    });
    expect(run.status).toBe(200);
    await request('A', 'GET', `/threads/${threadA}/runs/${run.data.run_id}/join`);

    const stateGet = await request('B', 'POST', `/threads/${threadA}/commands`, {
      id: 1,
      method: 'state.get',
      params: {},
    });
    expect([403, 404]).toContain(stateGet.status);

    let events = '';
    try {
      const response = await fetch(`${base}/threads/${threadA}/stream/events`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token('B')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ channels: ['values'] }),
        signal: AbortSignal.timeout(2_500),
      });
      const reader = response.body?.getReader();
      if (reader) {
        while (events.length < 4096) {
          const chunk = await reader.read();
          if (chunk.done) break;
          events += new TextDecoder().decode(chunk.value);
        }
        await reader.cancel().catch(() => undefined);
      }
    } catch {
      // Aucun événement reçu : le flux reste ouvert jusqu'à l'échéance.
    }
    expect(events).not.toContain('Protocole A');
  });

  it('ne change pas de conversation via un checkpoint falsifié', async () => {
    for (const [user, own, other] of [
      ['A', threadA, threadB],
      ['B', threadB, threadA],
    ] as const) {
      for (const endpoint of ['state/checkpoint', 'history']) {
        const result = await request(user, 'POST', `/threads/${own}/${endpoint}`, {
          checkpoint: { thread_id: other },
        });
        expect(result.status).toBe(200);
        expect(JSON.stringify(result.data)).toContain(`Bonjour ${user}`);
        expect(JSON.stringify(result.data)).not.toContain(`Bonjour ${user === 'A' ? 'B' : 'A'}`);
      }
    }
  });

  it('empêche le remplacement du propriétaire et les créations implicites', async () => {
    const updated = await request<Thread>('A', 'PATCH', `/threads/${threadA}`, {
      metadata: { owner: 'user_B', title: 'Titre A' },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.metadata.owner).toBe('user_A');
    const copy = await request<Thread>('A', 'POST', `/threads/${threadA}/copy`);
    expect(copy.status).toBe(200);
    expect(copy.data.metadata.owner).toBe('user_A');
    expect((await request('B', 'GET', `/threads/${copy.data.thread_id}`)).status).toBe(404);
    expect((await request('A', 'DELETE', `/threads/${copy.data.thread_id}`)).status).toBe(204);
    expect(
      (await request('B', 'POST', '/threads', { thread_id: threadA, if_exists: 'do_nothing' }))
        .status
    ).toBe(403);
    expect(
      (await request('A', 'POST', '/runs', { assistant_id: 'agent', input: { messages: [] } }))
        .status
    ).toBe(403);
    expect(
      (
        await request('A', 'POST', `/threads/${threadA}/runs`, {
          assistant_id: 'agent',
          input: { messages: [] },
          if_not_exists: 'create',
        })
      ).status
    ).toBe(403);
  });
});

import { FakeListChatModel } from '@langchain/core/utils/testing';
import { createAgent } from 'langchain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryMemoryPersistence } from '../../tools/__tests__/fixtures/inMemoryMemoryPersistence';
import { longTermMemoryMiddleware } from '../longTermMemoryMiddleware';
import { setMemoryPersistence } from '../memoryStore';

let persistence: InMemoryMemoryPersistence;

beforeEach(async () => {
  vi.stubEnv('MEMORY_IDENTITY_MODE', 'authenticated');
  persistence = new InMemoryMemoryPersistence();
  setMemoryPersistence(persistence);
  for (const [userId, memory] of [
    ['alice', 'Alice private fact'],
    ['bob', 'Bob private fact'],
    ['default', 'Shared local fact'],
  ]) {
    await persistence.upsert({
      userId,
      memory,
      topic: 'general',
      key: 'key',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    });
  }
});

afterEach(() => {
  setMemoryPersistence(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function testAgent() {
  const model = new FakeListChatModel({ responses: ['ok'] });
  // bindTools creates another FakeListChatModel instance.
  const generate = vi.spyOn(FakeListChatModel.prototype, '_generate');
  const stream = vi.spyOn(FakeListChatModel.prototype, '_streamResponseChunks');
  const agent = createAgent({
    model,
    tools: [],
    systemPrompt: 'Base system prompt',
    middleware: [longTermMemoryMiddleware],
  });
  const messages = () => generate.mock.calls[0]?.[0] ?? stream.mock.calls[0]?.[0];
  return { agent, generate, stream, messages };
}

describe('LongTermMemory middleware', () => {
  it('recalls the authenticated identity, ignoring a forged userId', async () => {
    const { agent, messages } = testAgent();
    await agent.invoke(
      { messages: [{ role: 'user', content: 'hello' }] },
      {
        configurable: { langgraph_auth_user_id: 'bob', userId: 'alice' },
      }
    );
    expect(JSON.stringify(messages())).toContain('Bob private fact');
    expect(JSON.stringify(messages())).not.toContain('Alice private fact');
    expect(JSON.stringify(messages())).not.toContain('Shared local fact');
  });

  it('uses the shared namespace in local mode, ignoring both identities', async () => {
    vi.stubEnv('MEMORY_IDENTITY_MODE', 'local');
    const { agent, messages } = testAgent();
    await agent.invoke(
      { messages: [{ role: 'user', content: 'hello' }] },
      {
        configurable: { langgraph_auth_user_id: 'bob', userId: 'alice' },
      }
    );
    expect(JSON.stringify(messages())).toContain('Shared local fact');
    expect(JSON.stringify(messages())).not.toContain('Alice private fact');
    expect(JSON.stringify(messages())).not.toContain('Bob private fact');
  });

  it.each([undefined, '', 'default', 42])(
    'fails closed for invalid identity %o before storage or model',
    async (identity) => {
      const list = vi.spyOn(persistence, 'list');
      const { agent, generate, stream } = testAgent();
      await expect(
        agent.invoke(
          { messages: [{ role: 'user', content: 'hello' }] },
          {
            configurable: { langgraph_auth_user_id: identity, userId: 'alice' },
          }
        )
      ).rejects.toThrow('Valid authenticated identity required');
      expect(list).not.toHaveBeenCalled();
      expect(generate).not.toHaveBeenCalled();
      expect(stream).not.toHaveBeenCalled();
    }
  );

  it('still calls the model without memory when storage fails', async () => {
    vi.spyOn(persistence, 'list').mockRejectedValue(new Error('unavailable'));
    const { agent, messages } = testAgent();
    await agent.invoke(
      { messages: [{ role: 'user', content: 'hello' }] },
      {
        configurable: { langgraph_auth_user_id: 'alice' },
      }
    );
    expect(JSON.stringify(messages())).not.toContain('Alice private fact');
    expect(JSON.stringify(messages())).toContain('Base system prompt');
  });
});

import { AIMessage, type ToolMessage } from '@langchain/core/messages';
import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import { ToolNode } from '@langchain/langgraph/prebuilt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { memoryKey, setMemoryPersistence, type MemoryPersistence } from '../../memory/memoryStore';
import { deleteMemoryTool, recallMemoriesTool, saveMemoryTool } from '../memoryTools';
import { InMemoryMemoryPersistence } from './fixtures/inMemoryMemoryPersistence';

/**
 * The memory tools read the caller identity from the `ToolRuntime` that
 * LangGraph injects (see ToolNode) and write to the project's own store. These
 * tests exercise that real injection path with an in-memory persistence: no
 * MongoDB, no model.
 */

type RunConfig = { authUserId?: unknown; userId?: unknown; threadId?: string };

const node = new ToolNode([saveMemoryTool, recallMemoriesTool, deleteMemoryTool]);

const runTool = async (
  name: string,
  args: Record<string, unknown>,
  config: RunConfig = {}
): Promise<string> => {
  const toolCall = new AIMessage({
    content: '',
    tool_calls: [{ name, args, id: 'call-1', type: 'tool_call' }],
  });

  const runConfig: LangGraphRunnableConfig = {
    configurable: {
      ...(config.authUserId !== undefined ? { langgraph_auth_user_id: config.authUserId } : {}),
      ...(config.userId !== undefined ? { userId: config.userId } : {}),
      ...(config.threadId ? { thread_id: config.threadId } : {}),
    },
  };

  const result = await node.invoke({ messages: [toolCall] }, runConfig);

  const message = result.messages[0] as ToolMessage;
  return typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
};

const save = (memory: string, config: RunConfig = {}, topic?: string) =>
  runTool('saveMemory', topic ? { memory, topic } : { memory }, config);

const recall = (config: RunConfig = {}, args: Record<string, unknown> = {}) =>
  runTool('recallMemories', args, config);

let persistence: InMemoryMemoryPersistence;

beforeEach(() => {
  vi.stubEnv('MEMORY_IDENTITY_MODE', 'authenticated');
  persistence = new InMemoryMemoryPersistence();
  setMemoryPersistence(persistence);
});

afterEach(() => {
  setMemoryPersistence(null);
  vi.unstubAllEnvs();
});

describe('memory tools — round trip', () => {
  it('gives a saved memory back to the same user, with its topic and date', async () => {
    expect(await save('User collects silver coins', { authUserId: 'alice' }, 'preferences')).toBe(
      'Memory saved under "preferences".'
    );

    const recalled = await recall({ authUserId: 'alice' });
    expect(recalled).toContain('User collects silver coins');
    expect(recalled).toContain('[preferences]');
    expect(recalled).toContain(new Date().toISOString().slice(0, 10));
  });

  it('files memories saved without a topic under "general"', async () => {
    await save('User lives in Paris', { authUserId: 'alice' });

    expect(await recall({ authUserId: 'alice' })).toContain('[general]');
  });

  it('recalls a memory through a keyword query', async () => {
    await save('User collects silver coins', { authUserId: 'alice' });

    const recalled = await recall({ authUserId: 'alice' }, { query: 'silver' });
    expect(recalled).toContain('silver coins');
    expect(recalled).not.toBe('No memories found for this user.');
  });

  it('falls back to the recent memories when the query matches nothing', async () => {
    await save('User collects silver coins', { authUserId: 'alice' });

    const recalled = await recall({ authUserId: 'alice' }, { query: 'zzz-no-such-term' });
    expect(recalled).toContain('silver coins');
  });

  it('reports an empty memory instead of failing when nothing was saved', async () => {
    expect(await recall({ authUserId: 'alice' })).toBe('No memories found for this user.');
  });
});

describe('memory tools — no duplicates', () => {
  it('overwrites a memory saved twice instead of piling up documents', async () => {
    await save('User collects silver coins', { authUserId: 'alice' }, 'preferences');
    await save('  user collects silver coins  ', { authUserId: 'alice' }, 'preferences');

    const recalled = await recall({ authUserId: 'alice' });
    expect(recalled.split('\n')).toHaveLength(1);
    expect(await persistence.list({ userId: 'alice', limit: 10 })).toHaveLength(1);
  });

  it('derives the same key from texts that only differ in case or accentuation', () => {
    expect(memoryKey('User prefers concise answers')).toBe(
      memoryKey('user prefers concise answers.')
    );
    expect(memoryKey('Préférences de Laurent')).toBe(memoryKey('preferences de Laurent'));
    expect(memoryKey('User prefers concise answers')).not.toBe(
      memoryKey('User prefers detailed answers')
    );
  });

  it('keeps the same text filed under two topics as two memories', async () => {
    await save('User collects silver coins', { authUserId: 'alice' }, 'preferences');
    await save('User collects silver coins', { authUserId: 'alice' }, 'hobbies');

    expect(await persistence.list({ userId: 'alice', limit: 10 })).toHaveLength(2);
  });
});

describe('memory tools — ordering and limit', () => {
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);

  it('returns the most recent memory first', async () => {
    await persistence.upsert({
      userId: 'alice',
      topic: 'general',
      key: 'older',
      memory: 'Older fact',
      createdAt: at(60),
      updatedAt: at(60),
    });
    await persistence.upsert({
      userId: 'alice',
      topic: 'general',
      key: 'newer',
      memory: 'Newer fact',
      createdAt: at(1),
      updatedAt: at(1),
    });

    const recalled = await recall({ authUserId: 'alice' });
    expect(recalled.indexOf('Newer fact')).toBeLessThan(recalled.indexOf('Older fact'));
  });

  it('honours the requested limit and caps it', async () => {
    for (const index of [1, 2, 3]) {
      await save(`Fact number ${index}`, { authUserId: 'alice' });
    }

    const limited = await recall({ authUserId: 'alice' }, { limit: 2 });
    expect(limited.split('\n')).toHaveLength(2);

    const capped = await recall({ authUserId: 'alice' }, { limit: 9999 });
    expect(capped.split('\n')).toHaveLength(3);
  });
});

describe('memory tools — user isolation', () => {
  it('never exposes one user memories to another', async () => {
    await save('User collects silver coins', { authUserId: 'alice' });

    expect(await recall({ authUserId: 'bob' })).toBe('No memories found for this user.');
  });

  it('keeps the shared local namespace out of authenticated memories', async () => {
    vi.stubEnv('MEMORY_IDENTITY_MODE', 'local');
    await save('Anonymous fact', { userId: 'alice', authUserId: 'alice' });
    expect(await recall({ userId: 'bob', authUserId: 'bob' })).toContain('Anonymous fact');

    vi.stubEnv('MEMORY_IDENTITY_MODE', 'authenticated');
    expect(await recall({ authUserId: 'alice' })).toBe('No memories found for this user.');
  });

  it('records the thread a memory was saved from', async () => {
    await save('User lives in Lyon', { authUserId: 'alice', threadId: 'thread-42' });

    const [stored] = await persistence.list({ userId: 'alice', limit: 1 });
    expect(stored.sourceThreadId).toBe('thread-42');
  });
});

describe('memory tools — identity boundary', () => {
  it('ignores a forged userId for save, search, recall and delete', async () => {
    await save('Alice secret', { authUserId: 'alice' }, 'private');
    await save('Bob secret', { authUserId: 'bob', userId: 'alice' }, 'private');

    const search = await recall({ authUserId: 'bob', userId: 'alice' }, { query: 'secret' });
    expect(search).toContain('Bob secret');
    expect(search).not.toContain('Alice secret');
    expect(await recall({ authUserId: 'bob', userId: 'alice' })).not.toContain('Alice secret');
    expect(await persistence.list({ userId: 'alice', limit: 10 })).toHaveLength(1);
    expect(await persistence.list({ userId: 'bob', limit: 10 })).toHaveLength(1);
    expect(
      await runTool('deleteMemory', { topic: 'private' }, { authUserId: 'bob', userId: 'alice' })
    ).toBe('Memory deleted.');
    expect(await recall({ authUserId: 'alice' })).toContain('Alice secret');
    expect(await recall({ authUserId: 'bob' })).toBe('No memories found for this user.');
  });

  it('uses default for all operations in local mode even with forged identities', async () => {
    vi.stubEnv('MEMORY_IDENTITY_MODE', 'local');
    await save('Shared fact', { authUserId: 'alice', userId: 'alice' }, 'shared');
    expect(await persistence.list({ userId: 'default', limit: 10 })).toHaveLength(1);
    expect(await recall({ authUserId: 'bob', userId: 'bob' }, { query: 'Shared' })).toContain(
      'Shared fact'
    );
    expect(await runTool('deleteMemory', { topic: 'shared' }, { authUserId: 'bob' })).toBe(
      'Memory deleted.'
    );
    expect(await recall()).toBe('No memories found for this user.');
  });

  it.each([undefined, null, '', ' ', 42, 'default'])(
    'does not touch storage with identity %o',
    async (authUserId) => {
      const upsert = vi.spyOn(persistence, 'upsert');
      const list = vi.spyOn(persistence, 'list');
      const search = vi.spyOn(persistence, 'search');
      const remove = vi.spyOn(persistence, 'remove');
      for (const [name, args] of [
        ['saveMemory', { memory: 'fact' }],
        ['recallMemories', { query: 'fact' }],
        ['deleteMemory', { topic: 'general' }],
      ] as const) {
        const result = await runTool(name, args, { authUserId, userId: 'alice' });
        expect(result).toContain('Valid authenticated identity required');
      }
      expect(upsert).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
      expect(search).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    }
  );
});

describe('memory tools — forgetting', () => {
  it('deletes a single memory by its key', async () => {
    await save('User collects silver coins', { authUserId: 'alice' });
    const [stored] = await persistence.list({ userId: 'alice', limit: 1 });

    expect(await runTool('deleteMemory', { key: stored.key }, { authUserId: 'alice' })).toBe(
      'Memory deleted.'
    );
    expect(await recall({ authUserId: 'alice' })).toBe('No memories found for this user.');
  });

  it('deletes every memory of a topic', async () => {
    await save('User collects silver coins', { authUserId: 'alice' }, 'preferences');
    await save('User lives in Lyon', { authUserId: 'alice' }, 'preferences');
    await save('User works in Lyon', { authUserId: 'alice' }, 'work');

    expect(await runTool('deleteMemory', { topic: 'preferences' }, { authUserId: 'alice' })).toBe(
      '2 memories deleted.'
    );
    expect(await recall({ authUserId: 'alice' })).toContain('User works in Lyon');
  });

  it('reports a miss instead of deleting anything', async () => {
    expect(await runTool('deleteMemory', { key: 'nope' }, { authUserId: 'alice' })).toBe(
      'No matching memory found.'
    );
  });

  it('deletes a memory quoted from memory, wording and accents aside', async () => {
    await save('User collects silver coins', { authUserId: 'alice' }, 'preferences');

    expect(
      await runTool(
        'deleteMemory',
        { memory: 'user collects SILVER coins.' },
        { authUserId: 'alice' }
      )
    ).toBe('Memory deleted.');
    expect(await recall({ authUserId: 'alice' })).toBe('No memories found for this user.');
  });

  it('forgets a memory filed under several topics at once', async () => {
    await save('User collects silver coins', { authUserId: 'alice' }, 'preferences');
    await save('User collects silver coins', { authUserId: 'alice' }, 'hobbies');

    expect(
      await runTool(
        'deleteMemory',
        { memory: 'User collects silver coins' },
        { authUserId: 'alice' }
      )
    ).toBe('2 memories deleted.');
  });

  it('asks for something to delete when given neither memory, topic nor key', async () => {
    expect(await runTool('deleteMemory', {}, { authUserId: 'alice' })).toContain(
      'Provide "memory", "topic" or "key"'
    );
  });

  it('never deletes another user memory', async () => {
    await save('User collects silver coins', { authUserId: 'alice' });

    expect(await runTool('deleteMemory', { topic: 'general' }, { authUserId: 'bob' })).toBe(
      'No matching memory found.'
    );
    expect(await recall({ authUserId: 'alice' })).toContain('silver coins');
  });
});

describe('memory tools — storage unavailable', () => {
  const failing: MemoryPersistence = {
    upsert: () => Promise.reject(new Error('down')),
    list: () => Promise.reject(new Error('down')),
    search: () => Promise.reject(new Error('down')),
    remove: () => Promise.reject(new Error('down')),
    close: () => Promise.resolve(),
  };

  beforeEach(() => setMemoryPersistence(failing));

  it('tells the model not to retry, on save, recall and delete alike', async () => {
    const expected = 'Long-term memory is unavailable right now (storage error). Do not retry.';

    expect(await save('User collects silver coins', { authUserId: 'alice' })).toBe(expected);
    expect(await recall({ authUserId: 'alice' })).toBe(expected);
    expect(await runTool('deleteMemory', { topic: 'general' }, { authUserId: 'alice' })).toBe(
      expected
    );
  });
});

import { MongoClient } from 'mongodb';
import { afterAll, describe, expect, it } from 'vitest';

import { closeMemoryPersistence, getMemoryPersistence, memoryKey } from '../memoryStore';

/**
 * Integration test against a real MongoDB — the part the in-memory double
 * cannot prove: unique index, `$text` search, server-side sort and delete scope.
 *
 * Skips itself when no database answers, so the suite stays green on a bare
 * machine (same convention as `pdfReader.real.test.ts`).
 */

const uri =
  process.env.MONGODB_ATLAS_URI ??
  process.env.MONGODB_LOCAL_URI ??
  'mongodb://127.0.0.1:27017/?directConnection=true';

const reachable = await (async () => {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 1_500 });
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.close().catch(() => undefined);
  }
})();

const USER = `real-test-${Date.now()}`;
const persistence = getMemoryPersistence();

const record = (memory: string, topic: string, minutesAgo = 0) => {
  const when = new Date(Date.now() - minutesAgo * 60_000);
  return {
    userId: USER,
    topic,
    key: memoryKey(memory),
    memory,
    createdAt: when,
    updatedAt: when,
  };
};

afterAll(async () => {
  if (!reachable) return;
  // A fresh handle: an earlier test may have closed the module-level one.
  const p = getMemoryPersistence();
  await p.remove({ userId: USER, topic: 'preferences' });
  await p.remove({ userId: USER, topic: 'hobbies' });
  await p.remove({ userId: USER, topic: 'work' });
  // Otherwise the open client keeps vitest's process alive.
  await closeMemoryPersistence();
});

describe.skipIf(!reachable)('long-term memory — real MongoDB', () => {
  it('overwrites the same memory instead of duplicating it', async () => {
    const first = record('User prefers concise answers', 'preferences', 5);
    const again = { ...record('User prefers concise answers', 'preferences', 1) };

    expect(await persistence.upsert(first)).toBe(true);
    expect(await persistence.upsert(again)).toBe(false);

    const stored = await persistence.list({ userId: USER, topic: 'preferences', limit: 10 });
    expect(stored).toHaveLength(1);
    expect(stored[0].updatedAt.getTime()).toBe(again.updatedAt.getTime());
  });

  it('keeps the same text filed under two topics as two memories', async () => {
    await persistence.upsert(record('User collects silver coins', 'preferences', 4));
    await persistence.upsert(record('User collects silver coins', 'hobbies', 3));

    const all = await persistence.list({ userId: USER, limit: 50 });
    expect(all.filter((doc) => doc.memory === 'User collects silver coins')).toHaveLength(2);
  });

  it('sorts by recency on the server and honours the limit', async () => {
    await persistence.upsert(record('User lives in Lyon', 'work', 10));
    await persistence.upsert(record('User works remotely', 'work', 1));

    const listed = await persistence.list({ userId: USER, topic: 'work', limit: 2 });
    expect(listed.map((doc) => doc.memory)).toEqual(['User works remotely', 'User lives in Lyon']);

    expect(await persistence.list({ userId: USER, topic: 'work', limit: 1 })).toHaveLength(1);
  });

  it('finds a memory by keywords through the $text index', async () => {
    const found = await persistence.search({
      userId: USER,
      terms: 'silver coins',
      limit: 5,
    });

    expect(found.length).toBeGreaterThan(0);
    expect(found[0].memory).toContain('silver coins');
  });

  it('never touches another user documents', async () => {
    expect(await persistence.list({ userId: `${USER}-other`, limit: 10 })).toHaveLength(0);
  });

  it('deletes a key wherever it was filed, and a topic as a whole', async () => {
    const key = memoryKey('User collects silver coins');

    // the 2 copies of that text (preferences + hobbies)
    expect(await persistence.remove({ userId: USER, key })).toBe(2);
    // the 2 work memories
    expect(await persistence.remove({ userId: USER, topic: 'work' })).toBe(2);
    // the remaining "prefers concise answers" memory
    expect(await persistence.remove({ userId: USER, topic: 'preferences' })).toBe(1);
    expect(await persistence.list({ userId: USER, limit: 50 })).toHaveLength(0);
  });

  it('reopens after close instead of keeping a dead client', async () => {
    await closeMemoryPersistence();

    const reopened = getMemoryPersistence();
    expect(reopened).not.toBe(persistence);

    // The point of the test: the socket is usable again, not merely that the
    // call returns.
    expect(Array.isArray(await reopened.list({ userId: USER, limit: 10 }))).toBe(true);
  });
});

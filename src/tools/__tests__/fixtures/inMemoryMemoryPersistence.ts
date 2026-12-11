import type {
  MemoryListQuery,
  MemoryPersistence,
  MemoryRecord,
  MemoryRemoveQuery,
  MemorySearchQuery,
} from '../../../memory/memoryStore';

/**
 * Test double for `MemoryPersistence` — same contract as the Mongo one, no
 * database. The Mongo-specific behaviour (indexes, `$text` scoring, server-side
 * sort) is covered by the end-to-end acceptance test instead.
 */
export class InMemoryMemoryPersistence implements MemoryPersistence {
  private readonly documents = new Map<string, MemoryRecord>();

  private identity(userId: string, topic: string, key: string): string {
    return `${userId}\u0000${topic}\u0000${key}`;
  }

  async upsert(record: MemoryRecord): Promise<boolean> {
    const id = this.identity(record.userId, record.topic, record.key);
    const existing = this.documents.get(id);

    this.documents.set(id, existing ? { ...record, createdAt: existing.createdAt } : { ...record });

    return existing === undefined;
  }

  async list({ userId, topic, limit }: MemoryListQuery): Promise<MemoryRecord[]> {
    return [...this.documents.values()]
      .filter((doc) => doc.userId === userId && (topic === undefined || doc.topic === topic))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, limit)
      .map((doc) => ({ ...doc }));
  }

  async search({ userId, terms, limit }: MemorySearchQuery): Promise<MemoryRecord[]> {
    const words = terms.toLowerCase().split(/\s+/).filter(Boolean);

    return [...this.documents.values()]
      .filter((doc) => {
        if (doc.userId !== userId) return false;
        const text = doc.memory.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, limit)
      .map((doc) => ({ ...doc }));
  }

  async remove({ userId, key, topic }: MemoryRemoveQuery): Promise<number> {
    let removed = 0;
    for (const [id, doc] of this.documents) {
      const matchesKey = key !== undefined && doc.userId === userId && doc.key === key;
      const matchesTopic = topic !== undefined && doc.userId === userId && doc.topic === topic;
      if (matchesKey || matchesTopic) {
        this.documents.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  /** Nothing to release: the double holds no connection. Data is kept. */
  async close(): Promise<void> {}
}

import { createHash } from 'node:crypto';

import { MongoClient, type Collection, type Db } from 'mongodb';

/**
 * Long-term memory — the "across-thread" store.
 *
 * A memory is a JSON document filed like a file in a folder:
 *
 *   namespace  ['memories', <userId>, <topic>]   → memories/alice/preferences
 *   key        stable slug derived from the memory text
 *   value      { memory, topic }
 *
 * The shape is deliberately the LangGraph `BaseStore` one, but the store is
 * owned here rather than handed to `createAgent`. Under `langgraph dev` the API
 * server overwrites `compiled.store` with its own store
 * (`@langchain/langgraph-api` → `dist/graph/load.mjs`: `compiled.store =
 * options?.store ?? store`), persisted to `.langgraph_api/.langgraphjs_api.store.json`
 * — so a `store` passed to the graph never reaches MongoDB.
 *
 * The Mongo client is opened on the first operation, not at import: the module
 * can be imported (by `langgraph dev`, a script, a test) with no database up.
 */

export const MEMORY_NAMESPACE_ROOT = 'memories';
/** User namespace used when the caller sends no `configurable.userId`. */
export const DEFAULT_USER = 'default';
export const DEFAULT_TOPIC = 'general';
export const DEFAULT_RECALL_LIMIT = 20;
export const MAX_RECALL_LIMIT = 200;
/** Longest slug prefix kept from the memory text. */
const SLUG_MAX_LENGTH = 60;
/** Short digest appended to the slug so two texts never share a key. */
const DIGEST_LENGTH = 8;

export interface MemoryRecord {
  userId: string;
  topic: string;
  key: string;
  memory: string;
  createdAt: Date;
  updatedAt: Date;
  /** Conversation the memory was saved from, when the caller passes a thread id. */
  sourceThreadId?: string;
}

export interface MemoryListQuery {
  userId: string;
  topic?: string;
  limit: number;
}

export interface MemorySearchQuery {
  userId: string;
  terms: string;
  limit: number;
}

export interface MemoryRemoveQuery {
  userId: string;
  /** Remove a single memory by its key. */
  key?: string;
  /** Remove every memory of a topic. */
  topic?: string;
}

export interface MemoryPersistence {
  /** Inserts or overwrites the (namespace, key) document. Returns true when created. */
  upsert(record: MemoryRecord): Promise<boolean>;
  /** Most recent memories first, all topics or a single one. */
  list(query: MemoryListQuery): Promise<MemoryRecord[]>;
  /** Full-text search over the memory text, most relevant then most recent first. */
  search(query: MemorySearchQuery): Promise<MemoryRecord[]>;
  /** Deletes by key or by topic; returns how many documents were removed. */
  remove(query: MemoryRemoveQuery): Promise<number>;
}

/** `memories/<userId>/<topic>` — the folder a memory is filed under. */
export const memoryNamespace = (userId: string, topic: string): string[] => [
  MEMORY_NAMESPACE_ROOT,
  userId,
  topic,
];

/**
 * Lowercase, accent-free, punctuation-free form. Both the digest and the slug
 * derive from it, so "Silver coins." and "silver coins" are the same memory.
 */
const keyNormalForm = (memory: string): string =>
  memory
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/**
 * Stable key for a memory text: a readable slug plus a short digest of the whole
 * normalised text (not of the truncated slug, so long memories never collide),
 * which lets saving the same fact twice overwrite one document.
 */
export const memoryKey = (memory: string): string => {
  const normalized = keyNormalForm(memory);
  const digest = createHash('sha256').update(normalized).digest('hex').slice(0, DIGEST_LENGTH);
  const slug = normalized.slice(0, SLUG_MAX_LENGTH).replace(/-+$/g, '');

  return slug ? `${slug}-${digest}` : `memory-${digest}`;
};

// ---------------------------------------------------------------------------
// MongoDB
// ---------------------------------------------------------------------------

interface MemoryDoc extends Omit<MemoryRecord, 'sourceThreadId'> {
  namespace: string[];
  namespaceStr: string;
  sourceThreadId?: string;
}

const MONGODB_TIMEOUT_MS = Number(process.env.MONGODB_TIMEOUT_MS ?? 5_000);
const MONGODB_SOCKET_TIMEOUT_MS = Number(process.env.MONGODB_SOCKET_TIMEOUT_MS ?? 20_000);
const MONGODB_DB_NAME = process.env.MONGODB_DB_NAME ?? 'langgraph';
const MONGODB_COLLECTION = process.env.MONGODB_MEMORY_COLLECTION ?? 'memories';

/**
 * Adds the missing driver timeouts to a connection string. The driver rejects a
 * duplicated option (`URI option "x" cannot appear more than once`), so a value
 * already present in the URI wins and is left untouched.
 */
export function applyMongoTimeouts(uri: string): string {
  const missing = (
    [
      ['serverSelectionTimeoutMS', MONGODB_TIMEOUT_MS],
      ['connectTimeoutMS', MONGODB_TIMEOUT_MS],
      ['socketTimeoutMS', MONGODB_SOCKET_TIMEOUT_MS],
    ] as const
  )
    .filter(([option]) => !uri.includes(`${option}=`))
    .map(([option, value]) => `${option}=${value}`)
    .join('&');

  if (!missing) return uri;

  return `${uri}${uri.includes('?') ? '&' : '?'}${missing}`;
}

const toRecord = (doc: MemoryDoc): MemoryRecord => ({
  userId: doc.userId,
  topic: doc.topic,
  key: doc.key,
  memory: doc.memory,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
  ...(doc.sourceThreadId ? { sourceThreadId: doc.sourceThreadId } : {}),
});

class MongoMemoryPersistence implements MemoryPersistence {
  private opening: Promise<Collection<MemoryDoc>> | null = null;

  constructor(private readonly uri: string) {}

  /** Opens the client and creates the indexes once, on first use. */
  private collection(): Promise<Collection<MemoryDoc>> {
    this.opening ??= (async () => {
      const client = await new MongoClient(this.uri).connect();
      const db: Db = client.db(MONGODB_DB_NAME);
      const collection = db.collection<MemoryDoc>(MONGODB_COLLECTION);

      await Promise.all([
        // A memory is identified by its folder *and* its filename: the same text
        // filed under two topics is two memories, one document each.
        collection.createIndex({ userId: 1, topic: 1, key: 1 }, { unique: true }),
        collection.createIndex({ userId: 1, updatedAt: -1 }),
        collection.createIndex({ memory: 'text' }),
      ]);

      return collection;
    })();

    return this.opening;
  }

  async upsert(record: MemoryRecord): Promise<boolean> {
    const collection = await this.collection();
    const namespace = memoryNamespace(record.userId, record.topic);

    const result = await collection.updateOne(
      { userId: record.userId, topic: record.topic, key: record.key },
      {
        $set: {
          memory: record.memory,
          updatedAt: record.updatedAt,
          ...(record.sourceThreadId ? { sourceThreadId: record.sourceThreadId } : {}),
        },
        $setOnInsert: {
          namespace,
          namespaceStr: namespace.join('/'),
          key: record.key,
          userId: record.userId,
          topic: record.topic,
          createdAt: record.createdAt,
        },
      },
      { upsert: true }
    );

    return (result.upsertedCount ?? 0) > 0;
  }

  async list({ userId, topic, limit }: MemoryListQuery): Promise<MemoryRecord[]> {
    const collection = await this.collection();
    const docs = await collection
      .find({ userId, ...(topic ? { topic } : {}) })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .toArray();

    return docs.map(toRecord);
  }

  async search({ userId, terms, limit }: MemorySearchQuery): Promise<MemoryRecord[]> {
    const collection = await this.collection();
    const docs = await collection
      .find(
        { userId, $text: { $search: terms } },
        { projection: { score: { $meta: 'textScore' } } }
      )
      .sort({ score: { $meta: 'textScore' }, updatedAt: -1 })
      .limit(limit)
      .toArray();

    return docs.map(toRecord);
  }

  async remove({ userId, key, topic }: MemoryRemoveQuery): Promise<number> {
    const collection = await this.collection();
    if (key) {
      // Forgetting a memory forgets it wherever it was filed.
      const result = await collection.deleteMany({ userId, key });
      return result.deletedCount;
    }
    if (topic) {
      const result = await collection.deleteMany({ userId, topic });
      return result.deletedCount;
    }
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

let persistence: MemoryPersistence | null = null;

/**
 * The active persistence. The Mongo client opens lazily, inside the first call.
 * Production URI wins over the local one; a local default keeps dev painless.
 */
export const getMemoryPersistence = (): MemoryPersistence => {
  if (!persistence) {
    const uri =
      process.env.MONGODB_ATLAS_URI ??
      process.env.MONGODB_LOCAL_URI ??
      'mongodb://127.0.0.1:27017/?directConnection=true';
    persistence = new MongoMemoryPersistence(applyMongoTimeouts(uri));
  }
  return persistence;
};

/** Overrides the persistence (tests). Pass null to restore the Mongo one. */
export const setMemoryPersistence = (next: MemoryPersistence | null): void => {
  persistence = next;
};

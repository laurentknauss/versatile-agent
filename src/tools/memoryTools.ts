import { tool, type ToolRuntime } from '@langchain/core/tools';
import { z } from 'zod';

import {
  DEFAULT_RECALL_LIMIT,
  DEFAULT_TOPIC,
  getMemoryPersistence,
  MAX_RECALL_LIMIT,
  memoryKey,
  type MemoryRecord,
} from '../memory/memoryStore';
import { resolveMemoryUserId } from '../memory/memoryIdentity';

/**
 * Long-term memory tools ("across-thread memory").
 *
 * The memories live in the project's own store (`src/memory/memoryStore.ts`),
 * filed as `memories/<userId>/<topic>` + a stable key — not in the graph's
 * `store`, which `langgraph dev` overwrites at load time (see the module doc).
 * Both tools and middleware resolve identity using the same server-mode policy.
 */

interface CallerContext {
  userId: string;
  threadId?: string;
}

const caller = (runtime: ToolRuntime<unknown, unknown>): CallerContext => {
  const configurable = runtime.config?.configurable;
  const userId = resolveMemoryUserId(configurable);
  const threadId =
    typeof configurable?.thread_id === 'string' ? configurable.thread_id.trim() : undefined;

  return {
    userId,
    ...(threadId ? { threadId } : {}),
  };
};

/** Short reason for the model, never a stack trace. */
const unavailable = (error: unknown): string => {
  const name = error instanceof Error ? error.name : '';
  const reason =
    name === 'MongoServerSelectionError' || name === 'MongoNetworkError'
      ? 'storage unreachable'
      : 'storage error';
  return `Long-term memory is unavailable right now (${reason}). Do not retry.`;
};

/**
 * Memories of a user, most recent first when no query is given, best match
 * first when one is — falling back to the recent ones when the full-text
 * search finds nothing. Throws when the storage is unreachable.
 */
export const fetchMemories = async (
  userId: string,
  options: { query?: string; limit?: number } = {}
): Promise<MemoryRecord[]> => {
  const persistence = getMemoryPersistence();
  const requested = options.limit;
  const limit = Number.isFinite(requested ?? NaN)
    ? Math.min(MAX_RECALL_LIMIT, Math.max(1, Math.trunc(requested as number)))
    : DEFAULT_RECALL_LIMIT;
  const terms = options.query?.trim();

  if (terms) {
    const matches = await persistence.search({ userId, terms, limit });
    if (matches.length > 0) return matches;
  }

  return persistence.list({ userId, limit });
};

/** `1. [topic] (2026-10-16) the memory` — the format the system prompt relies on. */
export const formatMemories = (records: MemoryRecord[]): string =>
  records
    .map(
      (record, index) =>
        `${index + 1}. [${record.topic}] (${record.updatedAt.toISOString().slice(0, 10)}) ${record.memory}`
    )
    .join('\n');

const NO_MEMORIES = 'No memories found for this user.';

const SaveMemorySchema = z.object({
  memory: z
    .string()
    .describe(
      'The durable fact or user preference to remember across conversations, written as a short statement (e.g. "User prefers concise French answers").'
    ),
  topic: z
    .string()
    .optional()
    .describe(
      'Optional topic/category to group the memory under (e.g. "preferences", "project", "health"). Defaults to "general".'
    ),
});

export const saveMemoryTool = tool(
  async (
    { memory, topic }: z.infer<typeof SaveMemorySchema>,
    runtime: ToolRuntime<unknown, unknown>
  ) => {
    const { userId, threadId } = caller(runtime);
    const filedTopic = topic?.trim() || DEFAULT_TOPIC;
    const text = memory.trim();

    if (!text) {
      return 'Nothing to save: the memory text was empty. Do not retry with the same arguments.';
    }

    const now = new Date();

    try {
      await getMemoryPersistence().upsert({
        userId,
        topic: filedTopic,
        key: memoryKey(text),
        memory: text,
        createdAt: now,
        updatedAt: now,
        ...(threadId ? { sourceThreadId: threadId } : {}),
      });
    } catch (error) {
      return unavailable(error);
    }

    return `Memory saved under "${filedTopic}".`;
  },
  {
    name: 'saveMemory',
    description:
      'Save a durable fact or user preference to long-term memory so it can be recalled in future conversations. Call when the user shares personal information, preferences, or facts worth remembering. Saving the same fact again overwrites it instead of duplicating it.',
    schema: SaveMemorySchema,
  }
);

const RecallMemoriesSchema = z.object({
  query: z
    .string()
    .optional()
    .describe(
      'What the user wants to remember, as a natural-language query. Omit to list the most recent memories.'
    ),
  limit: z.number().optional().describe('Maximum number of memories to return. Defaults to 20.'),
});

export const recallMemoriesTool = tool(
  async (
    { query, limit }: z.infer<typeof RecallMemoriesSchema>,
    runtime: ToolRuntime<unknown, unknown>
  ) => {
    const { userId } = caller(runtime);

    let records: MemoryRecord[];
    try {
      records = await fetchMemories(userId, {
        ...(query ? { query } : {}),
        ...(limit ? { limit } : {}),
      });
    } catch (error) {
      return unavailable(error);
    }

    return records.length === 0 ? NO_MEMORIES : formatMemories(records);
  },
  {
    name: 'recallMemories',
    description:
      'Recall facts and preferences previously saved to long-term memory. Call when the user asks "do you remember", references a past conversation, or when personal context would help answer.',
    schema: RecallMemoriesSchema,
  }
);

const DeleteMemorySchema = z.object({
  memory: z
    .string()
    .optional()
    .describe(
      'The memory to forget, quoted as closely as possible to how you remember it — the exact wording is not required.'
    ),
  topic: z.string().optional().describe('Forget every memory filed under this topic.'),
  key: z
    .string()
    .optional()
    .describe('Exact key of the memory, when the caller knows it (the chat UI never shows it).'),
});

export const deleteMemoryTool = tool(
  async (
    { memory, key, topic }: z.infer<typeof DeleteMemorySchema>,
    runtime: ToolRuntime<unknown, unknown>
  ) => {
    const { userId } = caller(runtime);

    const exactKey = key?.trim();
    const quoted = memory?.trim();

    const target = exactKey
      ? { key: exactKey }
      : quoted
        ? { key: memoryKey(quoted) }
        : topic?.trim()
          ? { topic: topic.trim() }
          : null;

    if (!target) {
      return 'Provide "memory", "topic" or "key" to forget something. Do not retry with the same arguments.';
    }

    let removed: number;
    try {
      removed = await getMemoryPersistence().remove({ userId, ...target });
    } catch (error) {
      return unavailable(error);
    }

    if (removed === 0) return 'No matching memory found.';
    return removed === 1 ? 'Memory deleted.' : `${removed} memories deleted.`;
  },
  {
    name: 'deleteMemory',
    description:
      'Forget something previously saved to long-term memory: one memory, quoted from what you remember, or every memory of a topic. Use when the user asks to forget, correct, or drop personal information.',
    schema: DeleteMemorySchema,
  }
);

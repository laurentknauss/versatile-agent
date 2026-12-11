import { createMiddleware } from 'langchain';

import { fetchMemories, formatMemories } from '../tools/memoryTools';
import { resolveMemoryUserId } from './memoryIdentity';

// Put remembered facts in the system message, not the conversation history.
const RECALLED_PER_MODEL_CALL = 10;

export const longTermMemoryMiddleware = createMiddleware({
  name: 'LongTermMemory',

  wrapModelCall: async (request, handler) => {
    // Resolve outside the storage catch: missing identity must fail closed.
    const userId = resolveMemoryUserId(request.runtime.configurable);

    let known;
    try {
      known = await fetchMemories(userId, { limit: RECALLED_PER_MODEL_CALL });
    } catch {
      // The memory store is unreachable: answer without it rather than fail the run.
      return handler(request);
    }

    if (known.length === 0) return handler(request);

    return handler({
      ...request,
      systemMessage: request.systemMessage.concat(
        `\n\nWHAT YOU ALREADY KNOW ABOUT THIS USER (long-term memory, recalled across conversations):
${formatMemories(known)}
Use it when it is relevant. Never recite this list, and never claim to remember something that is not in it.`
      ),
    });
  },
});

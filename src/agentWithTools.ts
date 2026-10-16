import { ChatDeepSeek } from '@langchain/deepseek';
import { ChatOpenAI } from '@langchain/openai';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createAgent, createMiddleware, type BuiltInState, AIMessage } from 'langchain';
import OpenAI from 'openai'; // important pour la moderation beforeHook avec omni-moderation-latest

import { SYSTEM_PROMPT } from './systemPrompt';
import { ALL_TOOLS_LIST } from './tools/tools';
import { fetchMemories, formatMemories } from './tools/memoryTools';
import { DEFAULT_USER } from './memory/memoryStore';

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const moderationMiddleware = createMiddleware({
  name: 'OpenAIModeration',

  // beforeAgent runs *once* per graph invocation, on the entry state — so the
  // only thing moderated is the user prompt. beforeModel would fire on every
  // ReAct iteration and send tool results to the moderation API too.
  beforeAgent: {
    hook: async (state: BuiltInState) => {
      const lastMessage = state.messages.at(-1);

      const input = typeof lastMessage?.content === 'string' ? lastMessage.content : '';

      if (!input) return;

      const moderation = await openai.moderations.create({
        model: 'omni-moderation-latest',
        input,
      });

      if (moderation.results[0]?.flagged) {
        // Refus conversationnel : le run se termine proprement avec un message
        // assistant visible dans le fil (au lieu d'une erreur de run brute).
        return {
          messages: [
            new AIMessage(
              'Désolé, votre demande a été bloquée par la politique de modération de contenu.'
            ),
          ],
          jumpTo: 'end',
        };
      }
    },
    canJumpTo: ['end'],
  },
});

// Long-term memory: what the user said in past conversations is put back in front
// of the model on every call, so it does not have to *decide* to look it up.
// The block is appended to the system message (never injected into the message
// history), and skipped entirely when the user has nothing stored yet.
const RECALLED_PER_MODEL_CALL = 10;

const longTermMemoryMiddleware = createMiddleware({
  name: 'LongTermMemory',

  wrapModelCall: async (request, handler) => {
    const configurable = request.runtime.configurable as { userId?: string } | undefined;
    const userId = configurable?.userId?.trim() || DEFAULT_USER;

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

// Model registry — switch provider at launch with CHAT_MODEL (default: deepseek).
// CHAT_MODEL=kimi pnpm dev  →  run on Kimi (Moonshot, OpenAI-compatible API)
const MODEL_REGISTRY = {
  deepseek: () => new ChatDeepSeek({ model: 'deepseek-flash', streaming: true }),
  kimi: () =>
    new ChatOpenAI({
      // ⚠️ nom de modèle à confirmer chez Moonshot
      model: 'kimi-k3',
      apiKey: process.env.MOONSHOT_API_KEY,
      configuration: { baseURL: 'https://api.moonshot.ai/v1' },
      streaming: true,
    }),
} satisfies Record<string, () => BaseChatModel>;

type ModelKey = keyof typeof MODEL_REGISTRY;

const modelKey = (process.env.CHAT_MODEL ?? 'deepseek') as ModelKey;
if (!(modelKey in MODEL_REGISTRY)) {
  throw new Error(
    `Unknown CHAT_MODEL "${modelKey}" — expected: ${Object.keys(MODEL_REGISTRY).join(', ')}`
  );
}

const model = MODEL_REGISTRY[modelKey]();

// The long-term memory store is owned by `src/memory/memoryStore.ts` (MongoDB,
// opened on first use) rather than handed to the graph: under `langgraph dev`
// the API server overwrites `compiled.store`, so a graph-level store never
// reaches MongoDB. Persisting the *threads* would need `createEmbedServer` —
// out of scope for now.
export const agent = createAgent({
  model,
  tools: ALL_TOOLS_LIST,
  systemPrompt: SYSTEM_PROMPT,
  middleware: [moderationMiddleware, longTermMemoryMiddleware],
});

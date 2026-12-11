import { ChatOpenAI } from '@langchain/openai';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createAgent, createMiddleware, type BuiltInState, AIMessage } from 'langchain';
import OpenAI from 'openai'; // important pour la moderation beforeHook avec omni-moderation-latest

import { SYSTEM_PROMPT } from './systemPrompt';
import { ALL_TOOLS_LIST } from './tools/tools';
import { longTermMemoryMiddleware } from './memory/longTermMemoryMiddleware';
import { createModelSelectionMiddleware } from './modelSelection';
import { isModelKey, type ModelKey } from './modelKeys';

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

const LITELLM_BASE_URL = process.env.LITELLM_BASE_URL ?? 'http://localhost:4000/v1';
const LITELLM_API_KEY = process.env.LITELLM_API_KEY;

if (!LITELLM_API_KEY) {
  throw new Error('LITELLM_API_KEY is required');
}

const MODEL_REGISTRY = {
  deepseek: () =>
    new ChatOpenAI({
      model: 'deepseek',
      apiKey: LITELLM_API_KEY,
      configuration: { baseURL: LITELLM_BASE_URL },
      streaming: true,
    }),
  kimi: () =>
    new ChatOpenAI({
      model: 'kimi',
      apiKey: LITELLM_API_KEY,
      configuration: { baseURL: LITELLM_BASE_URL },
      streaming: true,
    }),

  qwen: () =>
    new ChatOpenAI({
      model: 'qwen',
      apiKey: LITELLM_API_KEY,
      configuration: { baseURL: LITELLM_BASE_URL },
      streaming: true,
    }),
} satisfies Record<string, () => BaseChatModel>;

const modelKey = process.env.CHAT_MODEL ?? 'deepseek';
if (!isModelKey(modelKey)) {
  throw new Error(
    `Unknown CHAT_MODEL "${modelKey}" — expected: ${Object.keys(MODEL_REGISTRY).join(', ')}`
  );
}

const modelCache = new Map<ModelKey, BaseChatModel>();
function getModel(key: ModelKey): BaseChatModel {
  let model = modelCache.get(key);
  if (!model) {
    model = MODEL_REGISTRY[key]();
    modelCache.set(key, model);
  }
  return model;
}
const model = getModel(modelKey);
const modelSelectionMiddleware = createModelSelectionMiddleware(getModel, modelKey);

// The long-term memory store is owned by `src/memory/memoryStore.ts` (MongoDB,
// opened on first use) rather than handed to the graph: under `langgraph dev`
// the API server overwrites `compiled.store`, so a graph-level store never
// reaches MongoDB. Persisting the *threads* would need `createEmbedServer` —
// out of scope for now.
export const agent = createAgent({
  model,
  tools: ALL_TOOLS_LIST,
  systemPrompt: SYSTEM_PROMPT,
  middleware: [moderationMiddleware, modelSelectionMiddleware, longTermMemoryMiddleware],
});

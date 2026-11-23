import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createMiddleware } from 'langchain';

import { MODEL_KEYS, isModelKey, type ModelKey } from './modelKeys';

/** Select a model per run, without changing the shared agent or other runs. */
export function createModelSelectionMiddleware(
  getModel: (key: ModelKey) => BaseChatModel,
  defaultModel: ModelKey
) {
  return createMiddleware({
    name: 'ModelSelection',
    wrapModelCall: (request, handler) => {
      const requestedModel = request.runtime.configurable?.model_name;
      if (requestedModel !== undefined && !isModelKey(requestedModel)) {
        throw new Error(
          `Unknown model "${String(requestedModel)}" — expected: ${MODEL_KEYS.join(', ')}`
        );
      }
      return handler({ ...request, model: getModel(requestedModel ?? defaultModel) });
    },
  });
}

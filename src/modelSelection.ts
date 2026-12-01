import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createMiddleware } from 'langchain';

import { MODEL_KEYS, isModelKey, type ModelKey } from './modelKeys';

/**
 * Type de retour de la fabrique, figé explicitement.
 *
 * Sans cette annotation, TypeScript infère les paramètres génériques de
 * `createMiddleware` et l'étape « Extracting schemas » du build API remonte une
 * vraie erreur de compilation sur le fichier généré :
 *   src/__langgraph__source_agentWithTools.ts (136,34): Expected 14-15 arguments, but got 2.
 * `ReturnType` fige les valeurs par défaut de la signature et supprime cette erreur.
 *
 * ⚠️ L'avertissement voisin « Unsupported type: never » sur le symbole `__update`
 * subsiste malgré cette annotation (vérifié par rebuild) : il ne vient donc pas
 * de cette fabrique. Non bloquant — le build réussit et les runs passent — mais
 * Studio n'expose pas le schéma d'état du graphe.
 */
type ModelSelectionMiddleware = ReturnType<typeof createMiddleware>;

/** Select a model per run, without changing the shared agent or other runs. */
export function createModelSelectionMiddleware(
  getModel: (key: ModelKey) => BaseChatModel,
  defaultModel: ModelKey
): ModelSelectionMiddleware {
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

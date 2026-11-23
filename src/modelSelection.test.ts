import { FakeListChatModel } from '@langchain/core/utils/testing';
import { createAgent } from 'langchain';
import { describe, expect, it, vi } from 'vitest';

import { withModelSelection } from '../assistant-ui/lib/model-stream';
import { MODEL_KEYS, type ModelKey } from './modelKeys';
import { createModelSelectionMiddleware } from './modelSelection';

function testAgent(defaultModel: ModelKey = 'deepseek') {
  const models = {
    deepseek: new FakeListChatModel({ responses: ['DeepSeek'] }),
    kimi: new FakeListChatModel({ responses: ['Kimi'] }),
    qwen: new FakeListChatModel({ responses: ['Qwen'] }),
  };
  return createAgent({
    model: models[defaultModel],
    tools: [],
    middleware: [createModelSelectionMiddleware((key) => models[key], defaultModel)],
  });
}

describe('sélection du modèle par exécution', () => {
  it.each(MODEL_KEYS)('transmet %s du frontend au middleware de l’agent', async (model) => {
    const agent = testAgent();
    let actualRunConfig: Record<string, unknown> | undefined;
    const stream = withModelSelection(
      async (_messages, config) => {
        actualRunConfig = config.runConfig as Record<string, unknown>;
        return (async function* () {})();
      },
      () => model
    );

    await stream([], {
      abortSignal: new AbortController().signal,
      initialize: async () => ({ remoteId: 'test', externalId: 'test' }),
      runConfig: { tags: ['test'], configurable: { userId: 'laurent' } },
    });
    expect(actualRunConfig).toEqual({
      tags: ['test'],
      configurable: { userId: 'laurent', model_name: model },
    });
    const result = await agent.invoke(
      { messages: [{ role: 'user', content: 'Bonjour' }] },
      actualRunConfig
    );
    expect(result.messages.at(-1)?.content).toBe(
      { deepseek: 'DeepSeek', kimi: 'Kimi', qwen: 'Qwen' }[model]
    );
  });

  it('utilise le modèle par défaut sans sélection explicite', async () => {
    const result = await testAgent('kimi').invoke({
      messages: [{ role: 'user', content: 'Bonjour' }],
    });
    expect(result.messages.at(-1)?.content).toBe('Kimi');
  });

  it('isole des sélections concurrentes', async () => {
    const agent = testAgent();
    const results = await Promise.all(
      MODEL_KEYS.map((model_name) =>
        agent.invoke(
          { messages: [{ role: 'user', content: 'Bonjour' }] },
          { configurable: { model_name } }
        )
      )
    );
    expect(results.map((result) => result.messages.at(-1)?.content)).toEqual([
      'DeepSeek',
      'Kimi',
      'Qwen',
    ]);
  });

  it.each(['inconnu', 'constructor', null, 42])(
    'refuse le modèle invalide %s',
    async (model_name) => {
      await expect(
        testAgent().invoke(
          { messages: [{ role: 'user', content: 'Bonjour' }] },
          { configurable: { model_name } }
        )
      ).rejects.toThrow('Unknown model');
    }
  );

  it('conserve la sélection initiale lors de la reprise d’une interruption', async () => {
    const send = vi.fn<Parameters<typeof withModelSelection>[0]>(async () =>
      (async function* () {})()
    );
    const stream = withModelSelection(send, () => 'qwen');
    await stream([], {
      abortSignal: new AbortController().signal,
      initialize: async () => ({ remoteId: 'test', externalId: 'test' }),
      command: { resume: 'ok' },
      runConfig: { configurable: { model_name: 'kimi' } },
    });
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      runConfig: { configurable: { model_name: 'kimi' } },
    });
  });
});

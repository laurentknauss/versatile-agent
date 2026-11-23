import type { LangChainMessage, LangGraphStreamCallback } from '@assistant-ui/react-langgraph';
import type { ModelKey } from '../../src/modelKeys';

function record(value: unknown, name: string): Record<string, unknown> {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid LangGraph ${name}`);
  }
  return value as Record<string, unknown>;
}

/** Add the current selection to each run while retaining other run options. */
export function withModelSelection(
  stream: LangGraphStreamCallback<LangChainMessage>,
  getSelectedModel: () => ModelKey
): LangGraphStreamCallback<LangChainMessage> {
  return (messages, config) => {
    const runConfig = record(config.runConfig, 'runConfig');
    const configurable = record(runConfig.configurable, 'configurable');
    const model =
      config.command && configurable.model_name !== undefined
        ? configurable.model_name
        : getSelectedModel();
    return stream(messages, {
      ...config,
      runConfig: { ...runConfig, configurable: { ...configurable, model_name: model } },
    });
  };
}

export const MODEL_KEYS = ['deepseek', 'kimi', 'qwen'] as const;
export type ModelKey = (typeof MODEL_KEYS)[number];

export function isModelKey(value: unknown): value is ModelKey {
  return typeof value === 'string' && MODEL_KEYS.some((key) => key === value);
}

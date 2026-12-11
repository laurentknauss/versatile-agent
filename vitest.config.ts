import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The local Agent Server fixtures supply their own settings, never the project's .env.
  ...(process.env.RUN_AGENT_AUTH_INTEGRATION === '1' ? { envDir: false as const } : {}),
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'assistant-ui/lib/**/*.test.ts'],
    testTimeout: 10000,
  },
});

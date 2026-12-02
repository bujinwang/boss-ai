import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    globalSetup: ['./src/test/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? 'postgres://localhost:5432/bossai_test',
      APP_URL: 'http://localhost:5173',
      LOG_LEVEL: 'error',
      ANTHROPIC_API_KEY: '',
      ANTHROPIC_AUTH_TOKEN: '',
    },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});

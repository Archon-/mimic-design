import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Browser-backed suites share one machine; keep them from starving each other.
    fileParallelism: true,
    maxWorkers: 4,
  },
});

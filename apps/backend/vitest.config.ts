import { defineConfig } from 'vitest/config';

/**
 * Two Vitest "projects" share one config:
 *  - unit:        pure modules, no I/O, runs anywhere in milliseconds.
 *  - integration: handlers against DynamoDB Local (added in Phase 3).
 * CI runs them as separate jobs so a slow/flaky Docker dependency never blocks fast feedback.
 */
export default defineConfig({
  test: {
    reporters: process.env['CI'] ? ['default', 'junit'] : ['default'],
    outputFile: { junit: '../../reports/junit/backend.xml' },
    coverage: {
      provider: 'v8',
      include: ['src/domain/**'],
      reporter: ['text-summary', 'html', 'lcov'],
      reportsDirectory: '../../reports/coverage/backend',
      // The domain is pure logic with no I/O: there is no excuse for untested branches.
      thresholds: { lines: 100, functions: 100, branches: 95, statements: 100 },
    },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['test/unit/**/*.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          // Fails fast with a clear message if DynamoDB Local isn't running.
          globalSetup: ['test/integration/support/globalSetup.ts'],
          env: {
            DYNAMODB_ENDPOINT: process.env['DYNAMODB_ENDPOINT'] ?? 'http://localhost:8000',
            POWERTOOLS_LOG_LEVEL: 'SILENT',
            AWS_REGION: 'eu-west-2',
          },
          testTimeout: 15_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});

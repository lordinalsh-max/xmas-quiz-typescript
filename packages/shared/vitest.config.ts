import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    reporters: process.env['CI'] ? ['default', 'junit'] : ['default'],
    outputFile: { junit: '../../reports/junit/shared-unit.xml' },
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text-summary', 'html', 'lcov'],
      reportsDirectory: '../../reports/coverage/shared',
      thresholds: { lines: 100, functions: 100, branches: 95, statements: 100 },
    },
  },
});

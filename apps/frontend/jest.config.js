/**
 * Jest does not use Vite's pipeline, so it needs its own TypeScript/JSX transform.
 * @swc/jest compiles TS+JSX to CommonJS very quickly (it strips types; type errors are
 * caught by `tsc` in the typecheck job, not by the test runner — same as Vitest).
 *
 * @type {import('jest').Config}
 */
export default {
  testEnvironment: 'jsdom',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  setupFilesAfterEnv: ['<rootDir>/test/setupTests.ts'],
  transform: {
    '^.+\\.(t|j)sx?$': [
      '@swc/jest',
      {
        jsc: {
          parser: { syntax: 'typescript', tsx: true },
          transform: { react: { runtime: 'automatic' } },
        },
        module: { type: 'commonjs' },
      },
    ],
  },
  // CSS imports are irrelevant to behaviour tests; map them to an empty module.
  moduleNameMapper: {
    '\\.(css)$': '<rootDir>/test/styleStub.ts',
  },
  reporters: process.env.CI
    ? [
        'default',
        ['jest-junit', { outputDirectory: '../../reports/junit', outputName: 'frontend.xml' }],
      ]
    : ['default'],
  coverageDirectory: '../../reports/coverage/frontend',
};

# 0004 – Vitest for the backend, Jest + React Testing Library for the frontend

- Status: Accepted
- Date: 2026-12-05

## Context

The project is partly a learning exercise: hands-on experience of both Vitest and Jest is an
explicit goal, because both are common in job descriptions. Technically, one runner would
suffice. We need to decide where each runs so that the split is principled, not arbitrary.

## Options considered

| Option                               | Pros                                                                                                                                        | Cons                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **A. Vitest everywhere**             | One config style; native ESM + TS; shares Vite's transform with the frontend; fastest                                                       | No Jest experience — misses the stated goal                                                               |
| **B. Jest everywhere**               | Most widely deployed runner; huge ecosystem                                                                                                 | ESM support still experimental; needs a separate TS transform; slower; no Vitest experience               |
| **C. Vitest backend, Jest frontend** | Both runners in real use; each in a natural setting (Vitest projects for unit/integration; Jest + jsdom + RTL is the canonical React setup) | Two configs to maintain; Jest can't reuse Vite's transform, so it needs `@swc/jest`; two test-API imports |
| D. Jest backend, Vitest frontend     | Both runners                                                                                                                                | Vitest's best fit (a Vite app) is wasted; Jest's ESM friction lands on the Node/Lambda code that is ESM   |

## Decision

**Option C.** Vitest runs backend and shared-package tests (unit now, integration against
DynamoDB Local from Phase 3, as a second Vitest _project_). Jest with jsdom, `@swc/jest` and
React Testing Library runs frontend tests.

## Consequences

- Both runners use **explicit imports** (`from 'vitest'`, `from '@jest/globals'`) rather than
  globals, so each test file states which API it uses and types never clash.
- Jest compiles TS with SWC, which strips types without checking them — exactly like Vitest
  (esbuild). Type errors are caught by the separate `tsc` typecheck job in CI.
- Jest does not understand Vite-only features such as `import.meta.env`; the frontend will
  read configuration through one small module (Phase 5) so tests can substitute it.
- Both emit JUnit XML into `reports/junit/`, so CircleCI shows one combined test view.
- If the learning goal goes away, migrating the frontend to Vitest is mechanical: the RTL
  tests barely change.

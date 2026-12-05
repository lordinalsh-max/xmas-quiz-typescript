# 0009 – Pin TypeScript 6.0 rather than 7.0

- Status: Accepted
- Date: 2026-12-05

## Context

TypeScript 7 (the native, Go-based compiler) is the latest release (7.0.2). It is much
faster, but at the time of writing `typescript-eslint` 8.x declares support only for
TypeScript `>=4.8.4 <6.1.0`, because type-aware lint rules call the compiler's JavaScript API,
which 7.0 changed. Type-aware linting (`strictTypeChecked`) is a core part of our static
layer: it catches floating promises, unsafe `any` flow and non-exhaustive `switch`es.

## Options considered

| Option                                      | Pros                                                                 | Cons                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **A. TypeScript 6.0 (`~6.0.3`)**            | Fully supported by typescript-eslint; same language features we need | Slower typecheck (irrelevant at this repo's size)                       |
| B. TypeScript 7.0, syntax-only ESLint       | Fastest compiler                                                     | Loses all type-aware rules — the most valuable part of the static layer |
| C. TypeScript 7.0 for `tsc`, 6.0 for ESLint | Fast typecheck and type-aware lint                                   | Two compilers that may disagree; confusing to explain and maintain      |

## Decision

**Option A.** Pin `typescript` to `~6.0.3` (patch updates only).

## Consequences

- Revisit when typescript-eslint publishes TypeScript 7 support; the upgrade should be a
  version bump plus fixing any new errors.
- `~` (tilde) rather than `^` (caret) stops `npm install` from silently moving to 6.1, which
  typescript-eslint does not yet support either.

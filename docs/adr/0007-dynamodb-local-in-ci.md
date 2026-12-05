# 0007 – DynamoDB Local via docker compose locally and a CircleCI service container in CI

- Status: Accepted
- Date: 2026-12-05

## Context

Integration tests are the largest layer of the test suite. They run the real Lambda handlers
and repositories against a real DynamoDB engine so that key design, condition expressions,
transactions and pagination are exercised, not mocked. They must run on a laptop (Windows,
Docker Desktop) and in CircleCI, quickly and without AWS credentials.

## Options considered

| Option                                                      | Pros                                                                                                                                               | Cons                                                                                               |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **A. docker compose locally; CircleCI secondary container** | Fast: CI starts the container alongside the job on the default Docker executor; same image tag in both places; tests just read `DYNAMODB_ENDPOINT` | Developer must run `npm run db:up` first (global setup fails fast with that hint)                  |
| B. Testcontainers in the tests                              | Self-contained: tests start/stop their own container                                                                                               | In CircleCI it needs the slower `machine` executor or remote Docker with extra networking setup    |
| C. Mock the SDK (`aws-sdk-client-mock`)                     | No Docker; very fast                                                                                                                               | Tests the mock, not DynamoDB: condition expressions, transactions and pagination would be untested |
| D. A real DynamoDB table in a test AWS account              | Highest fidelity                                                                                                                                   | Needs credentials and cleanup; slower; costs; flaky across parallel runs                           |

## Decision

**Option A.** `docker-compose.yml` and the `integration-tests` CircleCI job both run
`amazon/dynamodb-local:3.3.2` in memory. Each test file creates its own uniquely named table
from `tableDefinition()` and drops it afterwards, so files run in parallel without
interference.

## Consequences

- DynamoDB Local is very close to, but not identical to, the service (for example, TTL
  deletion is not simulated, and throughput limits do not apply). Post-deployment smoke and
  end-to-end tests against staging cover the gap.
- The table definition in code must be kept in step with Terraform's (Phase 4).
- Unit tests stay in a separate job, so a slow container start never delays the fastest
  feedback.

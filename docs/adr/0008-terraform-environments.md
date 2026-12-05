# 0008 – Terraform: one root module, environments chosen by variables

- Status: Accepted
- Date: 2026-12-05

## Context

Staging and prod must be the same infrastructure with a few differences (names, table
protection, backups, CORS origins). The pipeline deploys staging, tests it, then promotes the
same build to prod. State must be remote and locked.

## Options considered

| Option                                                            | Pros                                                                                                                                             | Cons                                                                                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| **A. One root module + `env/<env>.tfvars` + per-env backend key** | One definition of the infrastructure; differences are explicit and reviewable in one small file; the CI job takes the environment as a parameter | Every apply must pass the right var file and backend config (the pipeline does this, never a human memory)              |
| B. Directory per environment calling shared modules               | Each environment's wiring is visible in its own folder                                                                                           | The wiring is duplicated, and drifts; two places to change for every new resource                                       |
| C. Terraform workspaces                                           | Built in; one directory                                                                                                                          | The current workspace is invisible state on a laptop — easy to apply to the wrong environment; awkward per-env backends |
| D. Terragrunt                                                     | DRY backends and inputs                                                                                                                          | Another tool to learn and explain; unnecessary at two environments                                                      |

## Decision

**Option A.** `infra/live` is the single root module. An environment is selected with
`-backend-config=backends/<env>.hcl` (its own state key, `live/<env>.tfstate`) and
`-var-file=env/<env>.tfvars`. The state bucket name contains the account ID, so it is passed
from a CI environment variable rather than committed. State lives in S3 with **native S3
locking** (`use_lockfile = true`, Terraform ≥ 1.10), so no DynamoDB lock table is needed.
`infra/bootstrap` is a separate root module for one-off, human-applied account setup.

## Consequences

- CI plans with a read-only role and applies **the saved plan file**, so what was reviewed
  is exactly what is applied, built from the same Lambda zips.
- Provider versions are pinned and the lock file records checksums for Linux (CI) and
  Windows (local) so both verify the same binaries.
- Adding prod is a new `.tfvars` file, backend file and deploy role — not new Terraform code.

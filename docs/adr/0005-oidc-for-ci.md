# 0005 – CircleCI authenticates to AWS with OIDC, not access keys

- Status: Accepted
- Date: 2026-12-05

## Context

The pipeline plans and applies Terraform and uploads the site, so it needs AWS credentials.
Whatever we give CI is the most exposed credential in the project: it lives in a third-party
system and is used on every push.

## Options considered

| Option                                        | Pros                                                                                                                                               | Cons                                                                                                 |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **A. OIDC federation (web identity)**         | No stored secret: each job gets a signed token that STS swaps for ~1 h credentials; trust can be pinned to project, repo, branch and config source | Initial setup (provider, trust policies); token claim formats must be matched exactly                |
| B. IAM user access keys in a CircleCI context | Simple; works everywhere                                                                                                                           | Long-lived secret; must be rotated by hand; a leak is valid until noticed; can't express "only main" |
| C. Self-hosted runner with an instance role   | No keys; runs inside AWS                                                                                                                           | A machine running all the time — against the "nothing always on" goal; patching                      |

## Decision

**Option A.** `infra/bootstrap` registers CircleCI's org issuer as an IAM OIDC provider and
creates two kinds of role:

- `xmas-quiz-ci-plan` — `ReadOnlyAccess` plus the state lock file; trusts **this CircleCI
  project on any branch**, so pull requests get a Terraform plan.
- `xmas-quiz-ci-deploy-<env>` — trusts only tokens whose V3 `sub` says the **code and the
  pipeline config both come from `main` of this repository**. Matching the config source
  matters: otherwise a branch could run a modified config against a trusted ref.

The deploy role is least-privilege by name prefix (`xmas-quiz-<env>-*`) wherever AWS ARNs
allow it. It may create IAM roles only under `/xmas-quiz/` and only with the
`xmas-quiz-app-boundary` permissions boundary attached, may pass them only to Lambda, and is
explicitly denied from removing boundaries, editing the boundary policy or changing any CI
role. These rules were checked with the IAM policy simulator before first use.

## Consequences

- Nothing to rotate or leak; CircleCI holds only non-secret role ARNs and the state bucket name.
- API Gateway and CloudFront resources have random IDs, so the deploy role's access to those
  two services can't be scoped by name. Mitigation: this account holds no other APIs or
  distributions; a stronger option later is a separate AWS account per environment.
- Prod (Phase 6) gets its own deploy role, additionally gated by a manual approval in the
  workflow.

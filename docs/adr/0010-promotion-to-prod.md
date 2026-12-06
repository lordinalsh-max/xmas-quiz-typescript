# 0010 – Promotion to prod: e2e on staging, a reviewed plan, a human approval

- Status: Accepted
- Date: 2026-12-06

## Context

Prod is where the family plays on Christmas Day; a broken deploy that morning can't wait for
a fix. Staging is identical infrastructure (ADR 0008), built from the same artefacts. We need
to decide what has to be true before prod changes, and who decides.

## Options considered

| Option                                                                      | Pros                                                                                                                            | Cons                                                                                                                  |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A. Deploy prod automatically after staging's smoke test                     | Fastest; no human step                                                                                                          | The smoke test proves wiring, not a game; nobody reads the infra diff before it lands on the family's data            |
| **B. e2e on staging → plan prod → manual approval → apply that saved plan** | A real game is played on staging first; the approver reads the exact prod plan (a job artifact); the apply can't differ from it | A click per release; a plan left waiting goes stale if prod changes meanwhile (the apply then fails safely)           |
| C. Release branches or tags for prod                                        | Familiar git-flow                                                                                                               | More process than one developer and a few releases a year need; the same commit is already tested on main             |
| D. Run the e2e test against prod too                                        | Proves prod end to end                                                                                                          | Needs the prod passphrase in CI and leaves test games in the family's data; the smoke test already proves prod wiring |

## Decision

**Option B.** On `main`: deploy staging, then run the Cypress test (a host in the browser,
two players simulated over WebSockets, a full two-question game) and the smoke test in
parallel. Only if both pass does CI plan prod with the read-only role and stop at a CircleCI
`approval` job. Approving applies the saved plan with the prod deploy role, then runs the
smoke test against prod.

The e2e test finds its quiz by title and only creates it when missing, so repeated runs
don't fill staging with quizzes; its games expire through TTL like any other. The staging
passphrase is the only secret in CI (`E2E_HOST_PASSPHRASE`); the prod passphrase is never
given to CI.

## Consequences

- A release reaches prod only after a full game has been played on identical infrastructure.
- The prod deploy role trusts only `main` of this repository (as staging's does). The
  approval is a CircleCI control, not an AWS one: anyone who can approve in CircleCI can
  deploy. That fits a one-person project; a team would restrict approval with a CircleCI
  context and security group, and could pin the prod role to that context's ID.
- Cypress only drives one browser, so players are Node WebSocket clients rather than real
  phone browsers. The phone UI is covered by the React Testing Library tests (ADR 0004).

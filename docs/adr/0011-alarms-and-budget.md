# 0011 – Alarms on prod only, plus an account budget

- Status: Accepted, amended 2026-12-15 (alarms off)
- Date: 2026-12-06

## Context

The app runs for a few hours a few times a year, so a problem must reach a person by email
rather than wait to be noticed on a dashboard. CloudWatch bills each metric an alarm lists
(about $0.10 a month each after the account's first 10), which is the largest fixed cost in a
project whose usage costs pennies.

## Options considered

| Option                                                            | Pros                                                       | Cons                                                                              |
| ----------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------- |
| A. One alarm per function per signal, in both environments        | Simple, alarm name says which function failed              | 38 metrics, about $2.80 a month, mostly for staging that tests already watch      |
| **B. Metric-math sums per signal; prod only; staging can opt in** | Five signals cover every failure path; about $0.90 a month | An email says "a Lambda failed", not which; the log group tells you               |
| C. Metrics Insights query alarms (`SELECT SUM(Errors) … WHERE …`) | One query covers all functions, new ones automatically     | Billed per metric analysed and outside the free tier; harder to read in Terraform |
| D. No alarms; rely on the budget                                  | Free                                                       | A broken game on Christmas morning sends no signal at all                         |

## Decision

**Option B.** Per environment: Lambda `Errors` and `Throttles` summed over all seven
functions, HTTP API `5xx`, WebSocket `ExecutionError` and `IntegrationError`, and DynamoDB
read/write throttle events. Each fires on one occurrence in five minutes, treats missing data
as OK (these metrics only exist when something goes wrong), and notifies an SNS topic with an
email subscription, sending the OK too. `alarms_enabled` is true in `env/prod.tfvars` and
false in `env/staging.tfvars`; the topic exists in both so switching is one variable.

The SNS topic is not encrypted: CloudWatch cannot publish to a topic using the AWS managed
`aws/sns` key, and a customer managed key ($1 a month) would protect alarm text that holds no
personal data. The alarm email address is private, so it is a CircleCI variable
(`TF_VAR_alarm_email`), never a committed file.

Separately, `infra/bootstrap` creates an account-wide AWS Budget of $5 a month that emails at
80% of actual spend and at 100% of forecast spend, catching cost problems alarms can't see
(abuse, a runaway loop, a forgotten resource).

## Consequences

- About $0.90 a month for prod alarms; staging's tests replace its alarms.
- The alarm names the signal, not the function: the email links to the alarm, and the
  function's log group (structured JSON from Powertools Logger) has the error.
- A new Lambda is covered automatically, because the sums iterate over `local.functions`.

## Amendment (2026-12-15): alarms off in prod too

The alarms did their job as a proof of concept, and the account is close to the end of its
free tier, so `alarms_enabled` is now false in `env/prod.tfvars` as well as staging, and the
variable defaults to false. The SNS topic and its email subscription stay (they cost nothing),
so turning alarms back on before a big game is one line in the tfvars. The $5 Budget stays:
it is free and is now the only cost alert.

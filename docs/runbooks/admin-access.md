# Runbook: human admin access to AWS

How people (not CI) get administrator access to the AWS account. CircleCI uses separate,
narrower OIDC roles (Phase 4, ADR 0005) and never these credentials.

## What exists

The account is the management account of an AWS Organization with an **organization
instance** of IAM Identity Center in `eu-west-2` (London). Set up on 2026-12-05:

| Identity Center resource | Value                                                       |
| ------------------------ | ----------------------------------------------------------- |
| Permission set           | `AdministratorAccess` (AWS managed policy), 8-hour sessions |
| Group                    | `Administrators`                                            |
| User                     | `sam-admin` (password + MFA, member of `Administrators`)    |
| Account assignment       | `Administrators` + `AdministratorAccess` → this account     |

Permissions are granted to the **group**, not the user: adding or removing an admin is a
single group-membership change.

> IAM Identity Center is not IAM. Its users do not appear under IAM → Users, and its console
> is regional (London) while IAM's is global. Open it by searching for "IAM Identity Center".

Why Identity Center rather than an IAM user: credentials are short-lived (no access keys on
disk), MFA is enforced at sign-in, and the role is assumed per session
(`AWSReservedSSO_AdministratorAccess_…`), which shows clearly in CloudTrail.

## Daily use (CLI)

The CLI profile `xmas-quiz-typescript` in `~/.aws/config` looks like this (fill in your own
values; the account ID and portal URL are in the Identity Center console under **Settings**):

```ini
[profile xmas-quiz-typescript]
sso_session = xmas-quiz
sso_account_id = <account-id>
sso_role_name = AdministratorAccess
region = eu-west-2

[sso-session xmas-quiz]
sso_start_url = https://<directory-id>.awsapps.com/start
sso_region = eu-west-2
sso_registration_scopes = sso:account:access
```

Sign in (opens a browser; credentials last up to 8 hours):

```sh
aws sso login --profile xmas-quiz-typescript
aws sts get-caller-identity --profile xmas-quiz-typescript
# Arn should be …:assumed-role/AWSReservedSSO_AdministratorAccess_…/sam-admin
```

When a command fails with an expired-token error, run `aws sso login` again. Tools that read
the profile (Terraform, the AWS MCP server) pick up the refreshed credentials; a long-running
MCP server may need reconnecting (`/mcp` → Reconnect) after the profile changes.

## Root user (break glass only)

Root has MFA enabled and no access keys. Use it only for tasks that require root (for
example account closure or changing the account's root email), never for day-to-day work
and never from the CLI.

## Re-creating this setup

The resources were created once with IAM Identity Center and Identity Store API calls
(`CreatePermissionSet`, `AttachManagedPolicyToPermissionSet`, `CreateGroup`, `CreateUser`,
`CreateGroupMembership`, `CreateAccountAssignment`). They are deliberately outside Terraform:
this is the identity Terraform itself runs as, so it has to exist first. A new user created
through the API receives no invitation; send one from the console with **Users → user →
Reset password → Send an email**. Check **Settings → Authentication → MFA** requires an MFA
device at every sign-in (this setting is console-only).

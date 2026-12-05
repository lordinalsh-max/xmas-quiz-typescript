# Runbook: bootstrap the AWS account for CI

`infra/bootstrap` is applied **once, by a human admin** (see `admin-access.md`), never by CI.
It creates the Terraform state bucket, the CircleCI OIDC identity provider, the CI roles and
their permissions boundary, and API Gateway's account-wide CloudWatch logging role.

Applied 2026-12-05 (17 resources).

## First apply (chicken and egg)

The S3 backend needs a bucket that this stack creates, so the first apply uses local state:

```sh
cd infra/bootstrap
printf 'terraform {\n  backend "local" {}\n}\n' > backend_override.tf   # *_override.tf is gitignored
export AWS_PROFILE=xmas-quiz-typescript
terraform init
terraform plan -out=bootstrap.tfplan        # review: everything should be "create"
terraform apply bootstrap.tfplan
```

Then move the state into the new bucket and delete the local copy:

```sh
rm backend_override.tf
terraform init -migrate-state -force-copy -backend-config="bucket=$(terraform output -raw state_bucket)"
terraform plan                               # must say: No changes
rm -f terraform.tfstate terraform.tfstate.backup bootstrap.tfplan
```

## Wire up CircleCI

In CircleCI → Project Settings → Environment Variables, add (none are secrets):

| Name                          | Value (from `terraform output`)  |
| ----------------------------- | -------------------------------- |
| `TF_STATE_BUCKET`             | `state_bucket`                   |
| `AWS_ROLE_ARN_PLAN`           | `ci_plan_role_arn`               |
| `AWS_ROLE_ARN_DEPLOY_STAGING` | `ci_deploy_role_arns["staging"]` |

## Later changes

Edit, then `terraform plan` / `terraform apply` as an admin with the S3 backend
(`-backend-config="bucket=…"` on init). To add prod, add `"prod"` to `var.environments`.

## Verifying the deploy role

The IAM policy simulator checks what a role can do without assuming it:

```sh
aws iam simulate-principal-policy \
  --policy-source-arn arn:aws:iam::<account-id>:role/xmas-quiz-ci-deploy-staging \
  --action-names iam:CreateRole \
  --resource-arns arn:aws:iam::<account-id>:role/escalate-admin
# EvalDecision should be implicitDeny: wrong path and no boundary
```

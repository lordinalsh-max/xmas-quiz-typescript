output "state_bucket" {
  description = "Terraform state bucket for every stack."
  value       = aws_s3_bucket.state.bucket
}

output "ci_plan_role_arn" {
  description = "Set as AWS_ROLE_ARN_PLAN in CircleCI."
  value       = aws_iam_role.ci_plan.arn
}

output "ci_deploy_role_arns" {
  description = "Set as AWS_ROLE_ARN_DEPLOY_<ENV> in CircleCI."
  value       = { for env, role in aws_iam_role.ci_deploy : env => role.arn }
}

output "app_boundary_arn" {
  description = "Permissions boundary every app role must carry."
  value       = aws_iam_policy.app_boundary.arn
}

output "oidc_provider_arn" {
  value = aws_iam_openid_connect_provider.circleci.arn
}

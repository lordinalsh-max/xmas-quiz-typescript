# CircleCI as an OpenID Connect identity provider. Each CI job receives a short-lived signed
# token from CircleCI; AWS STS verifies it against this provider and swaps it for temporary
# role credentials. No AWS access keys exist anywhere (ADR 0005).
locals {
  oidc_host = "oidc.circleci.com/org/${var.circleci_org_id}"

  # CircleCI's V3 token `sub` (CIRCLE_OIDC_TOKEN_V3) is
  #   org:<org>:project:<project>:user:<user>:checkout-source:<repo>:checkout-ref:<ref>:
  #   config-source:<repo>:config-ref:<ref>
  # Matching the whole string is the only way, in an AWS trust policy, to require that BOTH
  # the code and the pipeline config come from this repository's deploy branch.
  repo_source = "github.com/${var.github_repo}"
  deploy_ref  = "refs/heads/${var.deploy_branch}"
  deploy_sub = join(":", [
    "org", var.circleci_org_id,
    "project", var.circleci_project_id,
    "user", "*",
    "checkout-source", local.repo_source,
    "checkout-ref", local.deploy_ref,
    "config-source", local.repo_source,
    "config-ref", local.deploy_ref,
  ])
}

resource "aws_iam_openid_connect_provider" "circleci" {
  url            = "https://${local.oidc_host}"
  client_id_list = [var.circleci_org_id] # CircleCI's default audience is the org ID
  # No thumbprint_list: AWS validates CircleCI's certificate against its trusted CAs.
}

# Trust for the read-only plan role: any branch, but only this CircleCI project.
data "aws_iam_policy_document" "trust_plan" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.circleci.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.oidc_host}:aud"
      values   = [var.circleci_org_id]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.oidc_host}:oidc.circleci.com/project-id"
      values   = [var.circleci_project_id]
    }
  }
}

# Trust for deploy roles: this project, this repo's deploy branch, this repo's own config.
data "aws_iam_policy_document" "trust_deploy" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.circleci.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.oidc_host}:aud"
      values   = [var.circleci_org_id]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.oidc_host}:oidc.circleci.com/project-id"
      values   = [var.circleci_project_id]
    }
    condition {
      test     = "StringLike"
      variable = "${local.oidc_host}:sub"
      values   = [local.deploy_sub]
    }
  }
}

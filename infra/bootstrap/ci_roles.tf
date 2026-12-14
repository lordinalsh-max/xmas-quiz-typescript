locals {
  p        = data.aws_partition.current.partition
  arn_pfx  = "arn:${local.p}"
  ci_roles = "${local.arn_pfx}:iam::${local.account_id}:role/${var.project}-ci-*"
}

# ------------------------------------------------------------------ plan (read-only)

resource "aws_iam_role" "ci_plan" {
  name                 = "${var.project}-ci-plan"
  description          = "CircleCI terraform plan on any branch - read-only"
  assume_role_policy   = data.aws_iam_policy_document.trust_plan.json
  max_session_duration = 3600
}

resource "aws_iam_role_policy_attachment" "ci_plan_readonly" {
  role       = aws_iam_role.ci_plan.name
  policy_arn = "${local.arn_pfx}:iam::aws:policy/ReadOnlyAccess"
}

# ReadOnlyAccess can already read state; planning also takes the S3 lock file.
data "aws_iam_policy_document" "ci_plan_state_lock" {
  statement {
    actions   = ["s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.state.arn}/live/*.tflock"]
  }
}

resource "aws_iam_role_policy" "ci_plan_state_lock" {
  name   = "terraform-state-lock"
  role   = aws_iam_role.ci_plan.id
  policy = data.aws_iam_policy_document.ci_plan_state_lock.json
}

# -------------------------------------------------------------- deploy (per environment)

resource "aws_iam_role" "ci_deploy" {
  for_each             = var.environments
  name                 = "${var.project}-ci-deploy-${each.key}"
  description          = "CircleCI deploy to ${each.key} - deploy branch of this repo only"
  assume_role_policy   = data.aws_iam_policy_document.trust_deploy.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "ci_deploy" {
  for_each = var.environments

  # --- Terraform state for this environment only
  statement {
    sid       = "StateList"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.state.arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["live/${each.key}*"]
    }
  }
  statement {
    sid       = "StateReadWrite"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.state.arn}/live/${each.key}.tfstate", "${aws_s3_bucket.state.arn}/live/${each.key}.tfstate.tflock"]
  }

  # --- Resources named for this environment
  statement {
    sid     = "DynamoDb"
    actions = ["dynamodb:*"]
    resources = [
      "${local.arn_pfx}:dynamodb:${var.region}:${local.account_id}:table/${var.project}-${each.key}*",
    ]
  }
  statement {
    sid       = "Lambda"
    actions   = ["lambda:*"]
    resources = ["${local.arn_pfx}:lambda:${var.region}:${local.account_id}:function:${var.project}-${each.key}-*"]
  }
  statement {
    sid     = "SiteAndMediaBuckets"
    actions = ["s3:*"]
    resources = [
      "${local.arn_pfx}:s3:::${var.project}-${each.key}-site-${local.account_id}",
      "${local.arn_pfx}:s3:::${var.project}-${each.key}-site-${local.account_id}/*",
      "${local.arn_pfx}:s3:::${var.project}-${each.key}-media-${local.account_id}",
      "${local.arn_pfx}:s3:::${var.project}-${each.key}-media-${local.account_id}/*",
    ]
  }
  statement {
    sid     = "LogGroups"
    actions = ["logs:*"]
    resources = [
      "${local.arn_pfx}:logs:${var.region}:${local.account_id}:log-group:/aws/lambda/${var.project}-${each.key}-*",
      "${local.arn_pfx}:logs:${var.region}:${local.account_id}:log-group:/aws/apigateway/${var.project}-${each.key}-*",
    ]
  }
  statement {
    # Describe calls and API Gateway's log-delivery setup can't be scoped to a resource.
    sid = "LogsUnscoped"
    actions = [
      "logs:DescribeLogGroups",
      "logs:CreateLogDelivery",
      "logs:GetLogDelivery",
      "logs:UpdateLogDelivery",
      "logs:DeleteLogDelivery",
      "logs:ListLogDeliveries",
      "logs:PutResourcePolicy",
      "logs:DescribeResourcePolicies",
    ]
    resources = ["*"]
  }

  statement {
    sid       = "AlarmTopic"
    actions   = ["sns:*"]
    resources = ["${local.arn_pfx}:sns:${var.region}:${local.account_id}:${var.project}-${each.key}-*"]
  }
  statement {
    sid = "Alarms"
    actions = [
      "cloudwatch:PutMetricAlarm",
      "cloudwatch:DeleteAlarms",
      "cloudwatch:TagResource",
      "cloudwatch:UntagResource",
      "cloudwatch:ListTagsForResource",
    ]
    resources = ["${local.arn_pfx}:cloudwatch:${var.region}:${local.account_id}:alarm:${var.project}-${each.key}-*"]
  }
  statement {
    # Read-only and can't be scoped to a resource.
    sid       = "DescribeAlarms"
    actions   = ["cloudwatch:DescribeAlarms"]
    resources = ["*"]
  }

  # --- Services whose ARNs use random IDs, so they can't be scoped by name. Mitigation: this
  # account holds no other APIs or distributions (see ADR 0005).
  statement {
    sid       = "ApiGateway"
    actions   = ["apigateway:*"]
    resources = ["${local.arn_pfx}:apigateway:${var.region}::/*"]
  }
  statement {
    sid       = "CloudFront"
    actions   = ["cloudfront:*"]
    resources = ["*"]
  }

  # --- IAM: only roles under /xmas-quiz/ for this environment, and only with the boundary.
  statement {
    sid = "ManageAppRolesWithBoundary"
    actions = [
      "iam:CreateRole",
      "iam:PutRolePolicy",
      "iam:DeleteRolePolicy",
      "iam:AttachRolePolicy",
      "iam:DetachRolePolicy",
      "iam:PutRolePermissionsBoundary",
    ]
    resources = ["${local.arn_pfx}:iam::${local.account_id}:role/${var.project}/${var.project}-${each.key}-*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PermissionsBoundary"
      values   = [aws_iam_policy.app_boundary.arn]
    }
  }
  statement {
    sid = "ReadAndDeleteAppRoles"
    actions = [
      "iam:GetRole",
      "iam:GetRolePolicy",
      "iam:ListRolePolicies",
      "iam:ListAttachedRolePolicies",
      "iam:ListInstanceProfilesForRole",
      "iam:TagRole",
      "iam:UntagRole",
      "iam:UpdateRole",
      "iam:UpdateAssumeRolePolicy",
      "iam:DeleteRole",
    ]
    resources = ["${local.arn_pfx}:iam::${local.account_id}:role/${var.project}/${var.project}-${each.key}-*"]
  }
  statement {
    # Passing a role to Lambda is how a function gets its permissions; limit it to our
    # roles and to Lambda, otherwise PassRole is a privilege-escalation path.
    sid       = "PassAppRolesToLambdaOnly"
    actions   = ["iam:PassRole"]
    resources = ["${local.arn_pfx}:iam::${local.account_id}:role/${var.project}/${var.project}-${each.key}-*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["lambda.amazonaws.com"]
    }
  }

  # --- Guard rails: never weaken the boundary or touch the CI roles themselves.
  statement {
    sid       = "DenyBoundaryTampering"
    effect    = "Deny"
    actions   = ["iam:DeleteRolePermissionsBoundary", "iam:CreatePolicyVersion", "iam:DeletePolicy", "iam:DeletePolicyVersion", "iam:SetDefaultPolicyVersion"]
    resources = ["*"]
  }
  statement {
    sid         = "DenyChangingCiRoles"
    effect      = "Deny"
    not_actions = ["iam:GetRole", "iam:GetRolePolicy", "iam:ListRolePolicies", "iam:ListAttachedRolePolicies"]
    resources   = [local.ci_roles]
  }
}

resource "aws_iam_role_policy" "ci_deploy" {
  for_each = var.environments
  name     = "deploy-${each.key}"
  role     = aws_iam_role.ci_deploy[each.key].id
  policy   = data.aws_iam_policy_document.ci_deploy[each.key].json
}

# Permissions boundary: the MAXIMUM any role created by CI can ever do, whatever inline
# policy CI attaches to it. A role's effective permissions are the intersection of its
# policies and its boundary. Deploy roles may only create roles that carry this boundary,
# so a compromised pipeline cannot mint itself an administrator role.
data "aws_iam_policy_document" "app_boundary" {
  statement {
    sid       = "WriteOwnLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:${data.aws_partition.current.partition}:logs:${var.region}:${local.account_id}:log-group:/aws/lambda/${var.project}-*"]
  }

  statement {
    sid = "UseOwnTables"
    actions = [
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:Query",
      "dynamodb:ConditionCheckItem",
    ]
    resources = [
      "arn:${data.aws_partition.current.partition}:dynamodb:${var.region}:${local.account_id}:table/${var.project}-*",
      "arn:${data.aws_partition.current.partition}:dynamodb:${var.region}:${local.account_id}:table/${var.project}-*/index/*",
    ]
  }

  statement {
    sid       = "PushToWebSocketClients"
    actions   = ["execute-api:ManageConnections"]
    resources = ["arn:${data.aws_partition.current.partition}:execute-api:${var.region}:${local.account_id}:*"]
  }

  statement {
    # The quiz API signs presigned POSTs for host media uploads (infra/live/media.tf).
    sid       = "WriteOwnMedia"
    actions   = ["s3:PutObject"]
    resources = ["arn:${data.aws_partition.current.partition}:s3:::${var.project}-*-media-${local.account_id}/media/*"]
  }

  statement {
    sid       = "ReadOwnParameters"
    actions   = ["ssm:GetParameter"]
    resources = ["arn:${data.aws_partition.current.partition}:ssm:${var.region}:${local.account_id}:parameter/${var.project}/*"]
  }

  statement {
    sid       = "DecryptSecureStringsViaSsmOnly"
    actions   = ["kms:Decrypt"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${var.region}.amazonaws.com"]
    }
  }
}

resource "aws_iam_policy" "app_boundary" {
  name        = "${var.project}-app-boundary"
  description = "Permissions boundary for every IAM role created by xmas-quiz CI deployments"
  policy      = data.aws_iam_policy_document.app_boundary.json
}

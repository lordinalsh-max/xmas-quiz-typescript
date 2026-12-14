# One Lambda per handler, one IAM role per Lambda, and only the permissions each one uses.
locals {
  # table:     read/write the game table
  # host_key:  read the host-passphrase hash from SSM
  # broadcast: push to WebSocket clients (execute-api:ManageConnections) — needs WS_CALLBACK_URL
  # media:     sign uploads to the media bucket (s3:PutObject on media/*) — needs MEDIA_BUCKET
  functions = {
    "health"        = { table = false, host_key = false, broadcast = false, media = false, timeout = 3 }
    "quiz-api"      = { table = true, host_key = true, broadcast = false, media = true, timeout = 10 }
    "create-game"   = { table = true, host_key = true, broadcast = false, media = false, timeout = 10 }
    "join-game"     = { table = true, host_key = false, broadcast = true, media = false, timeout = 10 }
    "ws-connect"    = { table = true, host_key = false, broadcast = false, media = false, timeout = 10 }
    "ws-disconnect" = { table = true, host_key = false, broadcast = false, media = false, timeout = 10 }
    "ws-message"    = { table = true, host_key = false, broadcast = true, media = false, timeout = 15 }
  }

  # The stage name is a constant rather than a reference to the stage resource: the stage
  # depends on the routes, which depend on these functions, so referencing it here would be
  # a dependency cycle.
  ws_stage        = "live"
  ws_callback_url = "https://${aws_apigatewayv2_api.ws.id}.execute-api.${var.region}.amazonaws.com/${local.ws_stage}"
}

# Zip each esbuild bundle. The hash changes only when the code does, so unchanged
# functions are not redeployed.
data "archive_file" "fn" {
  for_each    = local.functions
  type        = "zip"
  source_dir  = "${var.lambda_dist_dir}/${each.key}"
  output_path = "${path.module}/.build/${each.key}.zip"
}

# Created by Terraform (not by Lambda on first invoke) so retention is set and the group is
# removed with the stack.
resource "aws_cloudwatch_log_group" "fn" {
  for_each          = local.functions
  name              = "/aws/lambda/${local.name}-${each.key}"
  retention_in_days = var.log_retention_days
}

data "aws_iam_policy_document" "lambda_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }
  }
}

resource "aws_iam_role" "fn" {
  for_each             = local.functions
  name                 = "${local.name}-${each.key}"
  path                 = "/${var.project}/"
  assume_role_policy   = data.aws_iam_policy_document.lambda_trust.json
  permissions_boundary = local.boundary_arn
}

data "aws_iam_policy_document" "fn" {
  for_each = local.functions

  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.fn[each.key].arn}:*"]
  }

  dynamic "statement" {
    for_each = each.value.table ? [1] : []
    content {
      sid = "Table"
      actions = [
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
        "dynamodb:Query",
        "dynamodb:ConditionCheckItem",
      ]
      resources = [aws_dynamodb_table.main.arn, "${aws_dynamodb_table.main.arn}/index/*"]
    }
  }

  dynamic "statement" {
    for_each = each.value.host_key ? [1] : []
    content {
      sid       = "HostKeyHash"
      actions   = ["ssm:GetParameter"]
      resources = ["${local.arn_pfx}:ssm:${var.region}:${local.account_id}:parameter${local.host_key_parameter}"]
    }
  }

  dynamic "statement" {
    for_each = each.value.host_key ? [1] : []
    content {
      sid       = "DecryptViaSsm"
      actions   = ["kms:Decrypt"]
      resources = ["*"] # the AWS managed aws/ssm key; restricted to use through SSM below
      condition {
        test     = "StringEquals"
        variable = "kms:ViaService"
        values   = ["ssm.${var.region}.amazonaws.com"]
      }
    }
  }

  dynamic "statement" {
    for_each = each.value.broadcast ? [1] : []
    content {
      sid       = "PostToWebSocketClients"
      actions   = ["execute-api:ManageConnections"]
      resources = ["${aws_apigatewayv2_api.ws.execution_arn}/${local.ws_stage}/POST/@connections/*"]
    }
  }

  # A presigned POST carries the signer's permissions: S3 checks this role when the browser
  # uploads, so the role needs PutObject even though the Lambda never uploads itself.
  dynamic "statement" {
    for_each = each.value.media ? [1] : []
    content {
      sid       = "SignMediaUploads"
      actions   = ["s3:PutObject"]
      resources = ["${aws_s3_bucket.media.arn}/media/*"]
    }
  }
}

resource "aws_iam_role_policy" "fn" {
  for_each = local.functions
  name     = "least-privilege"
  role     = aws_iam_role.fn[each.key].id
  policy   = data.aws_iam_policy_document.fn[each.key].json
}

resource "aws_lambda_function" "fn" {
  for_each         = local.functions
  function_name    = "${local.name}-${each.key}"
  role             = aws_iam_role.fn[each.key].arn
  runtime          = "nodejs26.x"
  architectures    = ["arm64"] # Graviton: ~20% cheaper per GB-second than x86
  handler          = "index.handler"
  filename         = data.archive_file.fn[each.key].output_path
  source_code_hash = data.archive_file.fn[each.key].output_base64sha256
  memory_size      = var.lambda_memory_mb
  timeout          = each.value.timeout

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.fn[each.key].name
  }

  environment {
    variables = merge(
      {
        TABLE_NAME              = aws_dynamodb_table.main.name
        HOST_KEY_PARAMETER      = local.host_key_parameter
        NODE_OPTIONS            = "--enable-source-maps"
        POWERTOOLS_SERVICE_NAME = var.project
        POWERTOOLS_LOG_LEVEL    = "INFO"
      },
      each.value.broadcast ? { WS_CALLBACK_URL = local.ws_callback_url } : {},
      each.value.media ? { MEDIA_BUCKET = aws_s3_bucket.media.bucket } : {},
    )
  }

  depends_on = [aws_iam_role_policy.fn, aws_cloudwatch_log_group.fn]
}

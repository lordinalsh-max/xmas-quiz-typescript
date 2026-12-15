# Alarms -> SNS topic -> email. Every alarm watches a sparse "something went wrong" metric:
# no data means nothing happened, so missing data is treated as OK (notBreaching), and a
# single failure in five minutes is worth an email on quiz day.
#
# Cost: CloudWatch bills each metric an alarm lists (about $0.10 a month each, first 10 free
# per account). One environment's alarms list 19 metrics. They are switched off in both
# environments (var.alarms_enabled) since December 2026: see ADR 0011 and README "Cost".

locals {
  alarm_actions = [aws_sns_topic.alarms.arn]

  # Metric-math alarms: one alarm per signal, summing the metric over every function.
  lambda_sum_alarms = {
    "lambda-errors" = {
      metric      = "Errors"
      description = "A Lambda function threw an error or timed out. Check its log group."
    }
    "lambda-throttles" = {
      metric      = "Throttles"
      description = "Lambda invocations were throttled (account concurrency limit reached)."
    }
  }

  simple_alarms = {
    "http-5xx" = {
      namespace   = "AWS/ApiGateway"
      metric      = "5xx"
      dimensions  = { ApiId = aws_apigatewayv2_api.http.id, Stage = aws_apigatewayv2_stage.http.name }
      description = "The HTTP API returned 5xx responses."
    }
    "ws-execution-errors" = {
      namespace   = "AWS/ApiGateway"
      metric      = "ExecutionError"
      dimensions  = { ApiId = aws_apigatewayv2_api.ws.id, Stage = aws_apigatewayv2_stage.ws.name }
      description = "The WebSocket API failed to invoke a route's Lambda."
    }
    "ws-integration-errors" = {
      namespace   = "AWS/ApiGateway"
      metric      = "IntegrationError"
      dimensions  = { ApiId = aws_apigatewayv2_api.ws.id, Stage = aws_apigatewayv2_stage.ws.name }
      description = "A WebSocket route's Lambda returned an error."
    }
    "dynamodb-read-throttles" = {
      namespace   = "AWS/DynamoDB"
      metric      = "ReadThrottleEvents"
      dimensions  = { TableName = aws_dynamodb_table.main.name }
      description = "DynamoDB throttled reads (on-demand table exceeded its throughput)."
    }
    "dynamodb-write-throttles" = {
      namespace   = "AWS/DynamoDB"
      metric      = "WriteThrottleEvents"
      dimensions  = { TableName = aws_dynamodb_table.main.name }
      description = "DynamoDB throttled writes (on-demand table exceeded its throughput)."
    }
  }
}

# The topic always exists (it costs nothing idle), so turning alarms on is one variable.
# No server-side encryption: CloudWatch can't publish to a topic encrypted with the AWS
# managed aws/sns key, and a customer managed key costs $1/month for alert text that holds
# no personal data.
resource "aws_sns_topic" "alarms" {
  name = "${local.name}-alarms"
}

# The address is private, so it is never committed: CircleCI passes it as TF_VAR_alarm_email.
# AWS emails a confirmation link; nothing is delivered until it is clicked.
resource "aws_sns_topic_subscription" "alarm_email" {
  count     = var.alarm_email == null ? 0 : 1
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

resource "aws_cloudwatch_metric_alarm" "lambda_sum" {
  for_each = var.alarms_enabled ? local.lambda_sum_alarms : {}

  alarm_name          = "${local.name}-${each.key}"
  alarm_description   = each.value.description
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions

  metric_query {
    id          = "total"
    expression  = "SUM([${join(",", [for k in keys(local.functions) : "m_${replace(k, "-", "_")}"])}])"
    label       = "${each.value.metric} (all functions)"
    return_data = true
  }

  dynamic "metric_query" {
    for_each = local.functions
    content {
      id = "m_${replace(metric_query.key, "-", "_")}"
      metric {
        namespace   = "AWS/Lambda"
        metric_name = each.value.metric
        dimensions  = { FunctionName = aws_lambda_function.fn[metric_query.key].function_name }
        period      = 300
        stat        = "Sum"
      }
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "simple" {
  for_each = var.alarms_enabled ? local.simple_alarms : {}

  alarm_name          = "${local.name}-${each.key}"
  alarm_description   = each.value.description
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = "Sum"
  period              = 300
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

# REST endpoints (ADR 0002): request/response operations outside the live game.
locals {
  http_routes = {
    "GET /health"                = "health"
    "POST /quizzes"              = "quiz-api"
    "GET /quizzes"               = "quiz-api"
    "GET /quizzes/{quizId}"      = "quiz-api"
    "PUT /quizzes/{quizId}"      = "quiz-api"
    "POST /media/upload-url"     = "quiz-api"
    "GET /media/library"         = "quiz-api"
    "POST /media/library"        = "quiz-api"
    "POST /media/library/delete" = "quiz-api"
    "POST /games"                = "create-game"
    "POST /games/join"           = "join-game"
  }
  http_functions = toset(values(local.http_routes))
}

resource "aws_apigatewayv2_api" "http" {
  name          = "${local.name}-http"
  protocol_type = "HTTP"

  # Browsers call the API from the CloudFront origin; API Gateway answers CORS preflights.
  cors_configuration {
    allow_origins = concat(["https://${aws_cloudfront_distribution.site.domain_name}"], var.extra_cors_origins)
    allow_methods = ["GET", "POST", "PUT", "OPTIONS"]
    allow_headers = ["content-type", "x-host-key"]
    max_age       = 3600
  }
}

resource "aws_apigatewayv2_integration" "http" {
  for_each               = local.http_functions
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.fn[each.key].invoke_arn
  payload_format_version = "2.0" # APIGatewayProxyEventV2 in the handlers
}

resource "aws_apigatewayv2_route" "http" {
  for_each  = local.http_routes
  api_id    = aws_apigatewayv2_api.http.id
  route_key = each.key
  target    = "integrations/${aws_apigatewayv2_integration.http[each.value].id}"
}

resource "aws_cloudwatch_log_group" "http_access" {
  name              = "/aws/apigateway/${local.name}-http"
  retention_in_days = var.log_retention_days
}

resource "aws_apigatewayv2_stage" "http" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_rate_limit  = var.http_throttle.rate_limit
    throttling_burst_limit = var.http_throttle.burst_limit
  }

  # One JSON line per request: who, what, how long, and which Lambda error (if any).
  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.http_access.arn
    format = jsonencode({
      requestId          = "$context.requestId"
      routeKey           = "$context.routeKey"
      status             = "$context.status"
      latencyMs          = "$context.responseLatency"
      integrationError   = "$context.integrationErrorMessage"
      integrationLatency = "$context.integration.latency"
      sourceIp           = "$context.identity.sourceIp"
      requestTime        = "$context.requestTime"
    })
  }
}

resource "aws_lambda_permission" "http" {
  for_each      = local.http_functions
  statement_id  = "AllowHttpApiInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn[each.key].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}

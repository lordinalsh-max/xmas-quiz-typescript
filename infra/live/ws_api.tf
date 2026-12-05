# Live game events over WebSockets (ADR 0002). Every client message goes to $default; the
# Lambda dispatches on the message's `type` field (a discriminated union in TypeScript).
locals {
  ws_routes = {
    "$connect"    = "ws-connect"
    "$disconnect" = "ws-disconnect"
    "$default"    = "ws-message"
  }
}

resource "aws_apigatewayv2_api" "ws" {
  name                       = "${local.name}-ws"
  protocol_type              = "WEBSOCKET"
  route_selection_expression = "$request.body.action" # no `action` routes: all go to $default
}

resource "aws_apigatewayv2_integration" "ws" {
  for_each           = local.ws_routes
  api_id             = aws_apigatewayv2_api.ws.id
  integration_type   = "AWS_PROXY"
  integration_uri    = aws_lambda_function.fn[each.value].invoke_arn
  integration_method = "POST"
}

resource "aws_apigatewayv2_route" "ws" {
  for_each  = local.ws_routes
  api_id    = aws_apigatewayv2_api.ws.id
  route_key = each.key
  target    = "integrations/${aws_apigatewayv2_integration.ws[each.key].id}"
}

resource "aws_cloudwatch_log_group" "ws_access" {
  name              = "/aws/apigateway/${local.name}-ws"
  retention_in_days = var.log_retention_days
}

resource "aws_apigatewayv2_stage" "ws" {
  api_id      = aws_apigatewayv2_api.ws.id
  name        = local.ws_stage
  auto_deploy = true

  default_route_settings {
    throttling_rate_limit  = var.ws_throttle.rate_limit
    throttling_burst_limit = var.ws_throttle.burst_limit
    logging_level          = "ERROR" # uses the account-wide role from infra/bootstrap
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.ws_access.arn
    # Never log $context.requestOverride or query strings: WS credentials travel in the URL.
    format = jsonencode({
      requestId     = "$context.requestId"
      connectionId  = "$context.connectionId"
      routeKey      = "$context.routeKey"
      eventType     = "$context.eventType"
      status        = "$context.status"
      integrationMs = "$context.integrationLatency"
      error         = "$context.error.message"
      requestTime   = "$context.requestTime"
    })
  }

  depends_on = [aws_apigatewayv2_route.ws]
}

resource "aws_lambda_permission" "ws" {
  for_each      = local.ws_routes
  statement_id  = "AllowWebSocketApiInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn[each.value].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.ws.execution_arn}/*/${each.key}"
}

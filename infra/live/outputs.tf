output "site_url" {
  value = "https://${aws_cloudfront_distribution.site.domain_name}"
}

output "http_api_url" {
  value = aws_apigatewayv2_api.http.api_endpoint
}

output "ws_url" {
  value = "${aws_apigatewayv2_api.ws.api_endpoint}/${aws_apigatewayv2_stage.ws.name}"
}

output "site_bucket" {
  value = aws_s3_bucket.site.bucket
}

output "media_bucket" {
  value = aws_s3_bucket.media.bucket
}

output "distribution_id" {
  value = aws_cloudfront_distribution.site.id
}

output "table_name" {
  value = aws_dynamodb_table.main.name
}

output "host_key_parameter" {
  description = "Set this SSM parameter by hand: docs/runbooks/host-passphrase.md"
  value       = local.host_key_parameter
}

output "alarm_topic_arn" {
  value = aws_sns_topic.alarms.arn
}

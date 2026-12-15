variable "environment" {
  description = "Environment name: staging or prod."
  type        = string
  validation {
    condition     = contains(["staging", "prod"], var.environment)
    error_message = "environment must be staging or prod."
  }
}

variable "region" {
  type    = string
  default = "eu-west-2"
}

variable "project" {
  type    = string
  default = "xmas-quiz"
}

variable "lambda_dist_dir" {
  description = "Directory holding one esbuild bundle per function (apps/backend/dist)."
  type        = string
  default     = "../../apps/backend/dist"
}

variable "lambda_memory_mb" {
  description = "More memory also means more CPU: 256 MB keeps cold starts short at negligible cost."
  type        = number
  default     = 256
}

variable "log_retention_days" {
  type    = number
  default = 14
}

variable "extra_cors_origins" {
  description = "Origins allowed to call the HTTP API besides the CloudFront site (e.g. the Vite dev server)."
  type        = list(string)
  default     = []
}

variable "http_throttle" {
  description = "HTTP API stage limits: a cost guard against abuse, far above family use."
  type = object({
    rate_limit  = number
    burst_limit = number
  })
  default = { rate_limit = 10, burst_limit = 20 }
}

variable "ws_throttle" {
  description = "WebSocket stage limits (messages per second across all clients)."
  type = object({
    rate_limit  = number
    burst_limit = number
  })
  default = { rate_limit = 50, burst_limit = 100 }
}

variable "table_deletion_protection" {
  description = "Prevent the DynamoDB table being deleted (on for prod)."
  type        = bool
  default     = false
}

variable "point_in_time_recovery" {
  description = "Continuous backups for the table (on for prod)."
  type        = bool
  default     = false
}

variable "alarms_enabled" {
  description = "Create the CloudWatch alarms (billed per metric; off in both environments since December 2026)."
  type        = bool
  default     = false
}

variable "alarm_email" {
  description = "Where alarm emails go. Private: supplied as TF_VAR_alarm_email, never committed."
  type        = string
  default     = null
  nullable    = true
}

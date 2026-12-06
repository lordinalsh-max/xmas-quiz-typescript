variable "region" {
  description = "Home region for the project."
  type        = string
  default     = "eu-west-2"
}

variable "project" {
  description = "Name prefix for every resource this project creates."
  type        = string
  default     = "xmas-quiz"
}

variable "circleci_org_id" {
  description = "CircleCI organization UUID (Organization Settings > Overview). Not a secret."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f-]{36}$", var.circleci_org_id))
    error_message = "Must be a UUID."
  }
}

variable "circleci_project_id" {
  description = "CircleCI project UUID (Project Settings > Overview). Not a secret."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f-]{36}$", var.circleci_project_id))
    error_message = "Must be a UUID."
  }
}

variable "github_repo" {
  description = "owner/name of the GitHub repository CircleCI builds."
  type        = string
}

variable "deploy_branch" {
  description = "The only branch allowed to deploy."
  type        = string
  default     = "main"
}

variable "environments" {
  description = "Environments that get a CI deploy role."
  type        = set(string)
  default     = ["staging", "prod"]
}

variable "monthly_budget_usd" {
  description = "AWS Budgets alert threshold for the whole account, in USD."
  type        = number
  default     = 5
}

variable "budget_email" {
  description = "Who gets budget alerts. Private: put it in an untracked *.auto.tfvars file."
  type        = string
  default     = null
  nullable    = true
}

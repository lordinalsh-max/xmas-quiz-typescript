# One root module for every environment (ADR 0008). An environment is chosen at init/plan
# time:
#   terraform init  -backend-config=backends/staging.hcl -backend-config="bucket=$TF_STATE_BUCKET"
#   terraform plan  -var-file=env/staging.tfvars
# The state bucket name contains the account ID, so it is passed in rather than committed.

terraform {
  required_version = ">= 1.10.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.8"
    }
  }

  backend "s3" {
    region       = "eu-west-2"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project     = var.project
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}

locals {
  name       = "${var.project}-${var.environment}" # prefix for every resource, e.g. xmas-quiz-staging
  account_id = data.aws_caller_identity.current.account_id
  arn_pfx    = "arn:${data.aws_partition.current.partition}"

  # Created by infra/bootstrap; every app role must carry it (the deploy role enforces this).
  boundary_arn = "${local.arn_pfx}:iam::${local.account_id}:policy/${var.project}-app-boundary"

  # Set out of band by a human (docs/runbooks/host-passphrase.md) so the value never enters
  # Terraform state. Terraform only knows the name.
  host_key_parameter = "/${var.project}/${var.environment}/host-key-hash"
}

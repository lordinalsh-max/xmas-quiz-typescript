# Bootstrap stack: applied once, by a human admin (sam-admin via IAM Identity Center),
# never by CI. It creates what CI needs before CI can do anything: the Terraform state
# bucket, the CircleCI OIDC trust, and the CI roles. See docs/runbooks/bootstrap.md.

terraform {
  required_version = ">= 1.10.0" # S3 native state locking (use_lockfile)

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  # The bucket below is created by this stack, so the very first apply uses local state;
  # afterwards the state is migrated into the bucket (terraform init -migrate-state).
  backend "s3" {
    key          = "bootstrap/terraform.tfstate"
    region       = "eu-west-2"
    encrypt      = true
    use_lockfile = true
    # bucket is supplied at init time: -backend-config="bucket=xmas-quiz-tfstate-<account-id>"
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project   = "xmas-quiz"
      Stack     = "bootstrap"
      ManagedBy = "terraform"
    }
  }
}

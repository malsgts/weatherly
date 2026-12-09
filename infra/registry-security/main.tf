# Apply separately in the dedicated development account. This setting owns
# the entire regional registry configuration, independent of cluster teardown.
terraform {
  required_version = ">= 1.10, < 2.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.0, < 7.0" }
  }
  backend "s3" {
    key          = "registry-security/dev.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}

variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "repository_filter" {
  type    = string
  default = "weatherly-dev"
}

provider "aws" {
  region = var.aws_region
}

resource "aws_ecr_registry_scanning_configuration" "weatherly" {
  scan_type = "ENHANCED"
  rule {
    scan_frequency = "CONTINUOUS_SCAN"
    repository_filter {
      filter      = var.repository_filter
      filter_type = "WILDCARD"
    }
  }
}

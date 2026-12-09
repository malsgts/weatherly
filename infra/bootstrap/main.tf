terraform {
  required_version = ">= 1.10, < 2.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.0, < 7.0" }
  }
}

variable "aws_region" {
  type    = string
  default = "us-east-1"
}
variable "project" {
  type    = string
  default = "weatherly-dev"
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,24}$", var.project))
    error_message = "Use a short lowercase project name."
  }
}
variable "github_repository" {
  type        = string
  description = "GitHub owner/repository allowed to use the deployment roles."
  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "Provide owner/repository."
  }
}
variable "existing_github_oidc_provider_arn" {
  type        = string
  default     = ""
  description = "Reuse an existing account-wide GitHub OIDC provider when present."
}
variable "github_oidc_subject_prefix" {
  type        = string
  description = "Exact sub_claim_prefix from GitHub's repository OIDC API, including immutable IDs for new repositories."
  validation {
    condition     = can(regex("^repo:[A-Za-z0-9_.-]+(@[0-9]+)?/[A-Za-z0-9_.-]+(@[0-9]+)?$", var.github_oidc_subject_prefix)) && replace(var.github_oidc_subject_prefix, "/@[0-9]+/", "") == "repo:${var.github_repository}"
    error_message = "Use the exact OIDC repository subject prefix for github_repository."
  }
}
provider "aws" {
  region = var.aws_region
  default_tags {
    tags = { Project = var.project, Environment = "dev", ManagedBy = "Terraform" }
  }
}
data "aws_caller_identity" "current" {}
locals {
  account = data.aws_caller_identity.current.account_id
  oidc    = var.existing_github_oidc_provider_arn != "" ? var.existing_github_oidc_provider_arn : aws_iam_openid_connect_provider.github[0].arn
}
resource "aws_s3_bucket" "state" {
  bucket        = "${var.project}-tfstate-${local.account}"
  force_destroy = false
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}
resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_policy" "state" {
  bucket = aws_s3_bucket.state.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Deny", Principal = "*", Action = "s3:*", Resource = [aws_s3_bucket.state.arn, "${aws_s3_bucket.state.arn}/*"], Condition = { Bool = { "aws:SecureTransport" = "false" } } }] })
}
# Keep recent state history for recovery without letting old versions accumulate forever.
resource "aws_s3_bucket_lifecycle_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    id     = "expire-old-state-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days           = 90
      newer_noncurrent_versions = 20
    }
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
  }
}
resource "aws_iam_openid_connect_provider" "github" {
  count          = var.existing_github_oidc_provider_arn == "" ? 1 : 0
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}
# Each role trusts exactly one purpose. A job reaches a role only by running in the
# matching GitHub environment, and those environments accept only the main branch.
# dev-infra also requires a reviewer before an apply job starts.
locals {
  github_role_subjects = {
    build          = ["${var.github_oidc_subject_prefix}:environment:dev-build"]
    infrastructure = ["${var.github_oidc_subject_prefix}:environment:dev-infra-plan", "${var.github_oidc_subject_prefix}:environment:dev-infra"]
  }
}
data "aws_iam_policy_document" "github_trust" {
  for_each = local.github_role_subjects
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [local.oidc]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = each.value
    }
  }
}
resource "aws_iam_role" "cluster" {
  name               = "${var.project}-cluster"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "eks.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy_attachment" "cluster" {
  role       = aws_iam_role.cluster.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonEKSClusterPolicy"
}
resource "aws_iam_role" "nodes" {
  name               = "${var.project}-nodes"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy_attachment" "nodes" {
  for_each   = toset(["AmazonEKSWorkerNodePolicy", "AmazonEC2ContainerRegistryPullOnly", "AmazonEKS_CNI_Policy"])
  role       = aws_iam_role.nodes.name
  policy_arn = "arn:aws:iam::aws:policy/${each.value}"
}
# VPC flow logs deliver rejected-traffic records to CloudWatch Logs through this role.
resource "aws_iam_role" "flow_logs" {
  name               = "${var.project}-flow-logs"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "vpc-flow-logs.amazonaws.com" }, Action = "sts:AssumeRole", Condition = { StringEquals = { "aws:SourceAccount" = local.account } } }] })
}
resource "aws_iam_role_policy" "flow_logs" {
  role = aws_iam_role.flow_logs.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogGroups", "logs:DescribeLogStreams"], Resource = ["arn:aws:logs:${var.aws_region}:${local.account}:log-group:/aws/vpc/${var.project}/flow-logs", "arn:aws:logs:${var.aws_region}:${local.account}:log-group:/aws/vpc/${var.project}/flow-logs:*"] }
  ] })
}
resource "aws_iam_role" "build" {
  name               = "${var.project}-github-build"
  assume_role_policy = data.aws_iam_policy_document.github_trust["build"].json
}
resource "aws_iam_role_policy" "build" {
  role = aws_iam_role.build.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
    { Effect = "Allow", Action = ["ecr:BatchCheckLayerAvailability", "ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage"], Resource = "arn:aws:ecr:${var.aws_region}:${local.account}:repository/${var.project}" }
  ] })
}
resource "aws_iam_role" "infrastructure" {
  name               = "${var.project}-github-infra"
  assume_role_policy = data.aws_iam_policy_document.github_trust["infrastructure"].json
}
resource "aws_iam_role_policy" "infrastructure" {
  role = aws_iam_role.infrastructure.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    # This is an elevated infrastructure role for a dedicated development account.
    # Application builds use the separate, repository-scoped ECR role above.
    { Effect = "Allow", Action = ["ec2:*", "elasticloadbalancing:*", "autoscaling:AttachLoadBalancerTargetGroups", "autoscaling:DetachLoadBalancerTargetGroups", "autoscaling:Describe*", "cloudfront:*", "logs:DescribeLogGroups", "logs:CreateLogGroup", "logs:DeleteLogGroup", "logs:PutRetentionPolicy", "logs:ListTagsForResource", "logs:TagResource", "logs:UntagResource"], Resource = "*" },
    { Effect = "Allow", Action = ["eks:*"], Resource = ["arn:aws:eks:${var.aws_region}:${local.account}:cluster/${var.project}", "arn:aws:eks:${var.aws_region}:${local.account}:nodegroup/${var.project}/*/*", "arn:aws:eks:${var.aws_region}:${local.account}:addon/${var.project}/*/*", "arn:aws:eks:${var.aws_region}:${local.account}:access-entry/${var.project}/*"] },
    { Effect = "Allow", Action = ["eks:ListClusters", "eks:DescribeAddonVersions", "eks:DescribeClusterVersions"], Resource = "*" },
    { Effect = "Allow", Action = ["ecr:*"], Resource = "arn:aws:ecr:${var.aws_region}:${local.account}:repository/${var.project}" },
    { Effect = "Allow", Action = ["iam:GetRole", "iam:PassRole"], Resource = [aws_iam_role.cluster.arn, aws_iam_role.nodes.arn, aws_iam_role.flow_logs.arn] },
    { Effect = "Allow", Action = ["iam:CreateServiceLinkedRole"], Resource = "*", Condition = { StringEquals = { "iam:AWSServiceName" = ["eks.amazonaws.com", "eks-nodegroup.amazonaws.com", "elasticloadbalancing.amazonaws.com", "autoscaling.amazonaws.com"] } } },
    { Effect = "Allow", Action = ["s3:ListBucket"], Resource = aws_s3_bucket.state.arn },
    { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${aws_s3_bucket.state.arn}/cluster/*" },
    { Effect = "Allow", Action = ["s3:DeleteObject"], Resource = "${aws_s3_bucket.state.arn}/cluster/*.tflock" },
    # Guardrail: EC2 and load balancer resources can be deleted only when Terraform tagged them for this project.
    { Effect = "Deny", Action = ["ec2:Delete*", "ec2:TerminateInstances", "elasticloadbalancing:Delete*"], Resource = "*", Condition = { StringNotEquals = { "aws:ResourceTag/Project" = var.project } } }
  ] })
}
output "state_bucket" { value = aws_s3_bucket.state.id }
output "build_role_arn" { value = aws_iam_role.build.arn }
output "infra_role_arn" { value = aws_iam_role.infrastructure.arn }
output "cluster_role_arn" { value = aws_iam_role.cluster.arn }
output "node_role_arn" { value = aws_iam_role.nodes.arn }
output "flow_logs_role_arn" { value = aws_iam_role.flow_logs.arn }
output "bootstrap_admin_arn" { value = data.aws_caller_identity.current.arn }

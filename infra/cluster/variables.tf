variable "aws_region" {
  type    = string
  default = "us-east-1"
}
variable "project" {
  type    = string
  default = "weatherly-dev"
}
variable "kubernetes_version" {
  type    = string
  default = "1.37"
}
variable "admin_arn" {
  type        = string
  description = "IAM user or role allowed to bootstrap and administer this development cluster."
  sensitive   = true
}
variable "admin_cidr" {
  type        = string
  description = "Administrator public IPv4 address with /32; Kubernetes API access is limited to it."
  sensitive   = true
  validation {
    condition     = can(cidrnetmask(var.admin_cidr)) && endswith(var.admin_cidr, "/32")
    error_message = "Supply your public IPv4 address followed by /32."
  }
}
variable "instance_type" {
  type    = string
  default = "t3.medium"
}
variable "origin_verify_secret" {
  type        = string
  description = "Random value CloudFront sends in the X-Origin-Verify header; the ALB rejects requests without it."
  sensitive   = true
  validation {
    condition     = can(regex("^[A-Za-z0-9]{32,128}$", var.origin_verify_secret))
    error_message = "Use 32 to 128 letters and digits, for example the hex string scripts/configure.mjs generates."
  }
}

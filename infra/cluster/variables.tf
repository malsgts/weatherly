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
  default = "1.36"
}
variable "admin_arn" {
  type        = string
  description = "IAM user or role allowed to bootstrap and administer this development cluster."
}
variable "admin_cidr" {
  type        = string
  description = "Administrator public IPv4 address with /32; Kubernetes API access is limited to it."
  validation {
    condition     = can(cidrnetmask(var.admin_cidr)) && endswith(var.admin_cidr, "/32")
    error_message = "Supply your public IPv4 address followed by /32."
  }
}
variable "instance_type" {
  type    = string
  default = "t3.medium"
}

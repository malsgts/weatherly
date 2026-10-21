#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=1.17.0
os="$(uname -s | tr '[:upper:]' '[:lower:]')"
arch="$(uname -m)"
case "$arch" in arm64|aarch64) arch=arm64;; x86_64) arch=amd64;; *) echo "Unsupported architecture: $arch" >&2; exit 1;; esac
mkdir -p .tools
archive="terraform_${version}_${os}_${arch}.zip"
curl --fail --silent --show-error --location "https://releases.hashicorp.com/terraform/${version}/${archive}" -o ".tools/${archive}"
curl --fail --silent --show-error --location "https://releases.hashicorp.com/terraform/${version}/terraform_${version}_SHA256SUMS" -o .tools/SHA256SUMS
cd .tools
awk -v archive="$archive" '$2 == archive { print }' SHA256SUMS > CHECKSUM
test -s CHECKSUM
shasum -a 256 -c CHECKSUM
unzip -o "$archive" terraform
./terraform version

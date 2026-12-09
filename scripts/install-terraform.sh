#!/usr/bin/env bash
# Install Terraform into .tools/ after checking HashiCorp's signature and the archive checksum.
set -euo pipefail
cd "$(dirname "$0")/.."
version=1.17.0
# HashiCorp's release signing key: https://www.hashicorp.com/trust/security
hashicorp_fingerprint=C874011F0AB405110D02105534365D9472D7468F
os="$(uname -s | tr '[:upper:]' '[:lower:]')"
arch="$(uname -m)"
case "$arch" in arm64|aarch64) arch=arm64;; x86_64) arch=amd64;; *) echo "Unsupported architecture: $arch" >&2; exit 1;; esac
sha256_check() { if command -v sha256sum > /dev/null; then sha256sum -c "$1"; else shasum -a 256 -c "$1"; fi; }
command -v gpg > /dev/null || { echo 'gpg is required to verify the Terraform release signature.' >&2; exit 1; }
mkdir -p .tools
base="https://releases.hashicorp.com/terraform/${version}"
archive="terraform_${version}_${os}_${arch}.zip"
curl --fail --silent --show-error --location "${base}/${archive}" -o ".tools/${archive}"
curl --fail --silent --show-error --location "${base}/terraform_${version}_SHA256SUMS" -o .tools/SHA256SUMS
curl --fail --silent --show-error --location "${base}/terraform_${version}_SHA256SUMS.sig" -o .tools/SHA256SUMS.sig
curl --fail --silent --show-error --location https://www.hashicorp.com/.well-known/pgp-key.txt -o .tools/hashicorp.asc
cd .tools
gnupg_home="$(mktemp -d)"
trap 'rm -rf "$gnupg_home"' EXIT
gpg --homedir "$gnupg_home" --batch --quiet --import hashicorp.asc
gpg --homedir "$gnupg_home" --batch --with-colons --fingerprint | grep -q "^fpr:::::::::${hashicorp_fingerprint}:" \
  || { echo 'Downloaded HashiCorp key does not match the pinned fingerprint.' >&2; exit 1; }
gpg --homedir "$gnupg_home" --batch --quiet --verify SHA256SUMS.sig SHA256SUMS
awk -v archive="$archive" '$2 == archive { print }' SHA256SUMS > CHECKSUM
test -s CHECKSUM
sha256_check CHECKSUM
unzip -o "$archive" terraform
./terraform version

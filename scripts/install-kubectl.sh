#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
os="$(uname -s | tr '[:upper:]' '[:lower:]')"
arch="$(uname -m)"
case "$arch" in arm64|aarch64) arch=arm64;; x86_64) arch=amd64;; *) echo "Unsupported architecture: $arch" >&2; exit 1;; esac
mkdir -p .tools
version="$(curl --fail --silent --show-error --location https://dl.k8s.io/release/stable-1.36.txt)"
[[ "$version" =~ ^v1\.36\.[0-9]+$ ]]
base="https://dl.k8s.io/release/${version}/bin/${os}/${arch}/kubectl"
curl --fail --silent --show-error --location "$base" -o .tools/kubectl
curl --fail --silent --show-error --location "$base.sha256" -o .tools/kubectl.sha256
cd .tools
checksum="$(cat kubectl.sha256)"
echo "${checksum}  kubectl" > KUBECTL_CHECKSUM
shasum -a 256 -c KUBECTL_CHECKSUM
chmod +x kubectl
./kubectl version --client

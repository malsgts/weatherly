#!/usr/bin/env bash
# Install kubectl matching the cluster's Kubernetes minor version into .tools/.
set -euo pipefail
cd "$(dirname "$0")/.."
minor=1.37
os="$(uname -s | tr '[:upper:]' '[:lower:]')"
arch="$(uname -m)"
case "$arch" in arm64|aarch64) arch=arm64;; x86_64) arch=amd64;; *) echo "Unsupported architecture: $arch" >&2; exit 1;; esac
sha256_check() { if command -v sha256sum > /dev/null; then sha256sum -c "$1"; else shasum -a 256 -c "$1"; fi; }
mkdir -p .tools
version="${KUBECTL_VERSION:-$(curl --fail --silent --show-error --location "https://dl.k8s.io/release/stable-${minor}.txt")}"
[[ "$version" =~ ^v${minor//./\\.}\.[0-9]+$ ]] || { echo "Unexpected kubectl version: $version" >&2; exit 1; }
base="https://dl.k8s.io/release/${version}/bin/${os}/${arch}/kubectl"
curl --fail --silent --show-error --location "$base" -o .tools/kubectl
curl --fail --silent --show-error --location "$base.sha256" -o .tools/kubectl.sha256
cd .tools
echo "$(cat kubectl.sha256)  kubectl" > KUBECTL_CHECKSUM
sha256_check KUBECTL_CHECKSUM
# The checksum comes from the same server as the binary. With cosign installed, also check
# the Kubernetes release signature, which proves who built it.
if command -v cosign > /dev/null; then
  curl --fail --silent --show-error --location "$base.sig" -o kubectl.sig
  curl --fail --silent --show-error --location "$base.cert" -o kubectl.cert
  cosign verify-blob kubectl --signature kubectl.sig --certificate kubectl.cert \
    --certificate-identity krel-trust@k8s-releng-prod.iam.gserviceaccount.com \
    --certificate-oidc-issuer https://accounts.google.com
else
  echo 'cosign not found: skipped the Kubernetes release signature check (checksum verified).' >&2
fi
chmod +x kubectl
./kubectl version --client

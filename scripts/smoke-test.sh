#!/usr/bin/env bash
# Start a built image, then check its health endpoint and home page.
set -euo pipefail
image="${1:?Usage: scripts/smoke-test.sh IMAGE}"
name="weatherly-smoke-$$"
docker run -d --name "$name" --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  -p 127.0.0.1:18080:8080 "$image" > /dev/null
trap 'docker rm -f "$name" > /dev/null' EXIT
curl --fail --silent --show-error --retry 10 --retry-all-errors --retry-delay 1 http://127.0.0.1:18080/healthz
echo
curl --fail --silent --show-error http://127.0.0.1:18080/ | grep -qF 'Your weather, at a glance'
echo "Smoke test passed for $image"

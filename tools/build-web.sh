#!/bin/sh
# Build the Developer-branded web client and sync it into frontend/serve/.
# Previews mount frontend/serve/, which is updated in place, so a running
# container keeps serving while the build output directory is recreated.
set -eu
cd "$(dirname "$0")/../frontend"
NWEB_BRAND=brands/developer NWEB_OUT_NAME=developer python3 build.py >/dev/null
mkdir -p serve
rsync -a --delete out/web-developer/ serve/
echo "web client ready: frontend/serve ($(cat serve/version.json))"

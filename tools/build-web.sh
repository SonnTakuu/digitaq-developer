#!/bin/sh
# Build the Developer-branded web client and sync it into frontend/serve/.
# Previews mount frontend/serve/, which is updated in place, so a running
# container keeps serving while the build output directory is recreated.
# Only the build's own entries are replaced; other sub-directories of serve/
# (prototype sites) are kept (see tools/sync-web-serve.sh, tools/test-sync-web-serve.sh).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../frontend"
NWEB_BRAND=brands/developer NWEB_OUT_NAME=developer python3 build.py >/dev/null
mkdir -p serve
sh "$here/sync-web-serve.sh" out/web-developer serve
echo "web client ready: frontend/serve ($(cat serve/version.json))"

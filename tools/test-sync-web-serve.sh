#!/bin/sh
# Self-check: a prototype directory in serve/ must survive the sync, while the
# build's own directories are mirrored (stale files inside them are removed).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir -p "$t/out/assets" "$t/serve/assets" "$t/serve/t999-proto"
echo new > "$t/out/assets/a.js"; echo v2 > "$t/out/version.json"
echo stale > "$t/serve/assets/old.js"; echo proto > "$t/serve/t999-proto/index.html"
sh "$here/sync-web-serve.sh" "$t/out" "$t/serve"
[ "$(cat "$t/serve/t999-proto/index.html")" = proto ] || { echo "FAIL: prototype dir was removed"; exit 1; }
[ "$(cat "$t/serve/assets/a.js")" = new ] || { echo "FAIL: build dir not synced"; exit 1; }
[ ! -e "$t/serve/assets/old.js" ] || { echo "FAIL: stale file in build dir kept"; exit 1; }
[ "$(cat "$t/serve/version.json")" = v2 ] || { echo "FAIL: top-level file not synced"; exit 1; }
echo "ok: prototype dirs survive sync"

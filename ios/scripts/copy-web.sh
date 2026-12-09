#!/bin/sh
# Build phase: copy the web client build into the app bundle's web/ (offline fallback via the local nweb-offline scheme).
# Source: DD_WEB_SRC if set (release-ios.sh passes the build of the committed head), else ../frontend/serve
# (produced by tools/build-web.sh). Without a build the app still works online, just without the fallback.
set -e
SRC="${DD_WEB_SRC:-${SRCROOT}/../frontend/serve}"
DST="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}/web"
if [ ! -f "$SRC/index.html" ]; then
  echo "warning: no web build at $SRC; this build has no offline fallback"
  exit 0
fi
mkdir -p "$DST"
rsync -a --delete --exclude 'nview/' --exclude '*.mp4' --exclude '.DS_Store' "$SRC/" "$DST/"
echo "web client copied: $(du -sh "$DST" | cut -f1)"

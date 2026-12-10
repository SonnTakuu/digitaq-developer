#!/bin/sh
# T-431：不开模拟器，用夹具看板的真实回包验原生页的读数逻辑（额度结论、阻塞分类、简报分组）。
# 用法：先起夹具  PANELS_PORT=18931 node tools/panels-fixture.mjs <dir>/fx.json &
#       再把 /api/collab/board?project=all、/api/collab/ai-usage、/api/digest?range=since 存成 <dir>/board.json usage.json digest.json（Owner 登录后），
#       然后  sh ios/tests/T431/run-panels-logic.sh <dir>
set -e
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); DIR=${1:?dir with board.json usage.json digest.json}
TMP=$(mktemp -d "${TMPDIR:-/tmp}/panels-logic.XXXXXX")
P=$ROOT/ios/DigitaqDev/NativePages/Panels
cp "$ROOT/ios/DigitaqDev/NativePages/Panels/PageJSON.swift" "$P/PanelsText.swift" "$P/PanelsWords.swift" "$TMP/"
sed 's/^import DigitaqPageKit//' "$P/PanelsData.swift" > "$TMP/PanelsData.swift"
sed -i '' 's/^public //; s/ public / /g' "$TMP/PageJSON.swift"
cp "$ROOT/ios/tests/T431/panels-logic-main.swift" "$TMP/main.swift"
swiftc -o "$TMP/t" "$TMP"/*.swift && "$TMP/t" "$DIR"
rm -rf "$TMP"

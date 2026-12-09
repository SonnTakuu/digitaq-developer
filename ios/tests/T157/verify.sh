#!/bin/bash
# T-157: seed the old NWEB shell's daily reminder under a TEST bundle id, launch the fixed cleanup over it,
# read the notification lists back. Usage: tests/T157/verify.sh <simulator-udid> <outdir>
set -euo pipefail
UDID=$1; OUT=$2; BID=life.digitaq.t157test
cd "$(dirname "$0")/../.."
mkdir -p "$OUT"
cp tests/T157/Probe.swift DigitaqDev/T157Probe.swift
cp DigitaqDev/DigitaqDevApp.swift "$OUT/DigitaqDevApp.swift.orig"
trap 'rm -f DigitaqDev/T157Probe.swift; cp "$OUT/DigitaqDevApp.swift.orig" DigitaqDev/DigitaqDevApp.swift' EXIT
sed -i '' 's/NWEBLegacyCleanup.runOnce()   \/\/ T-157/T157Probe.run()/' DigitaqDev/DigitaqDevApp.swift
xcodebuild -project DigitaqDev.xcodeproj -scheme DigitaqDev -configuration Debug -sdk iphonesimulator \
  -destination "id=$UDID" -derivedDataPath "$OUT/dd" CODE_SIGNING_ALLOWED=NO CODE_SIGN_IDENTITY= \
  DD_BUNDLE_ID=$BID build > "$OUT/build.log" 2>&1
APP="$OUT/dd/Build/Products/Debug-iphonesimulator/DigitaqDev.app"
xcrun simctl uninstall "$UDID" $BID 2>/dev/null || true
xcrun simctl install "$UDID" "$APP"
# 1. old shell stand-in: seed
xcrun simctl launch --terminate-running-process "$UDID" $BID -T157Seed >/dev/null; sleep 12
C=$(xcrun simctl get_app_container "$UDID" $BID data); cp "$C/Documents/t157-seeded.json" "$OUT/1-before.json"
xcrun simctl terminate "$UDID" $BID || true
# 2. upgrade launch: the real NWEBLegacyCleanup.runOnce()
xcrun simctl launch --terminate-running-process "$UDID" $BID -T157Dump >/dev/null; sleep 10
cp "$C/Documents/t157-after.json" "$OUT/2-after-upgrade-launch.json"
# 3. next launch: marker set, nothing re-scanned, own notification still there
rm "$C/Documents/t157-after.json"
xcrun simctl launch --terminate-running-process "$UDID" $BID -T157Dump >/dev/null; sleep 10
cp "$C/Documents/t157-after.json" "$OUT/3-after-second-launch.json"
xcrun simctl terminate "$UDID" $BID || true
xcrun simctl uninstall "$UDID" $BID

#!/bin/sh
# T-245: unit test for the watch chat timestamp (ThreadStampText). Host-only, no simulator.
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
xcrun swiftc -parse-as-library -o "$out/stamp" "$here/../../DigitaqDevWatch/ThreadStampText.swift" "$here/ThreadStampTest.swift"
"$out/stamp"

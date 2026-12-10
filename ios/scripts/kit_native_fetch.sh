#!/bin/sh
# 把素材库 swift/ 在 ios/KIT_NATIVE_PIN 钉的标签上的内容取到 ios/.kit-pkg/DigitaqKit（gitignore，不进仓库）。
# KIT_NATIVE_PIN 写 kit-v 标签，或（标签还没打时）素材库 main 上的完整提交号。
# 工程里的本地包引用指向这里；xcodebuild 前先跑一次。已是同一标签就不重取。
set -eu
here="$(cd "$(dirname "$0")/.." && pwd)"
kit="${DIGITAQ_KIT_HOME:-~/DigitaqAgent/digitaq-kit}"
tag="$(tr -d '[:space:]' < "$here/KIT_NATIVE_PIN")"
case "$tag" in kit-v*) ref="refs/tags/$tag^{commit}";; *) ref="$tag^{commit}";; esac
commit="$(git -C "$kit" rev-parse --verify "$ref")"
git -C "$kit" merge-base --is-ancestor "$commit" refs/heads/main || { echo "标签 $tag 不在素材库 main 上" >&2; exit 1; }
dest="$here/.kit-pkg/DigitaqKit"
if [ -f "$dest/.kit-commit" ] && [ "$(cat "$dest/.kit-commit")" = "$commit" ]; then echo "kit-native $tag ($commit) 已就绪"; exit 0; fi
rm -rf "$dest"; mkdir -p "$dest"
git -C "$kit" archive "$commit" swift | tar -x -C "$dest" --strip-components=1 -f -
echo "$commit" > "$dest/.kit-commit"
echo "kit-native $tag ($commit) 已取出到 $dest"

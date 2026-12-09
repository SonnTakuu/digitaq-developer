#!/bin/sh
# Usage: sync-web-serve.sh <build output dir> <serve dir>
# Mirrors the build output into the serve dir, but only for the entries the
# build itself produces (its top-level files and directories). Any other
# sub-directory in the serve dir (prototype sites such as serve/t156v5/) is
# left alone: a plain `rsync --delete` of the whole tree used to wipe them.
set -eu
out=${1:?build output dir}
serve=${2:?serve dir}
mkdir -p "$serve"
for p in "$out"/* "$out"/.[!.]*; do
  [ -e "$p" ] || continue
  n=$(basename "$p")
  if [ -d "$p" ]; then
    mkdir -p "$serve/$n"
    rsync -a --delete "$p/" "$serve/$n/"
  else
    rsync -a "$p" "$serve/$n"
  fi
done

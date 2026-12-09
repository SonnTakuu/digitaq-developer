#!/usr/bin/env python3
"""T-395: write the SDK's live version for the version view.
Latest kit tag kit-v0.<S>00.<F>.<P> (four-part, retired) shows as three-part 0.<S>.<F> (kit-v0.200.6.0 -> 0.2.6).
usage: sdk-version.py <kit repo> <out version.json>   (point NWEB_SDK_VERSION_FILE at the out file)"""
import json, re, subprocess, sys

def three(tag):
    m = re.fullmatch(r"kit-v0\.(\d+)\.(\d+)\.\d+", tag)
    if not m or int(m[1]) % 100 or int(m[1]) < 200:
        return None
    return f"0.{int(m[1]) // 100}.{int(m[2])}"

def latest(tags):
    got = [(tuple(map(int, v.split("."))), v, t) for t in tags if (v := three(t))]
    return max(got)[1:] if got else None

if __name__ == "__main__":
    repo, out = sys.argv[1:3]
    tags = subprocess.check_output(["git", "-C", repo, "tag", "--list", "kit-v0.*"], text=True).split()
    hit = latest(tags)
    if not hit:
        sys.exit("no kit-v0.<S>00.<F>.<P> tag")
    json.dump({"version": hit[0], "tag": hit[1]}, open(out, "w"))
    print(hit[0], hit[1])

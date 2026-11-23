#!/usr/bin/env python3
"""Scan a release tree offline. Report paths, line numbers and rule names only."""
import argparse
import ipaddress
import json
import os
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
RULES = {
    "private key": r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----",
    "service token": r"\b(?:gh[pousr]_[\w-]{20,}|github_pat_[\w-]{24,}|(?:AKIA|ASIA)[A-Z0-9]{16}|sk-(?:proj-)?[\w-]{24,}|xox[bapsr]-[\w-]{16,}|eyJ[\w-]{8,}\.eyJ[\w-]+\.[\w-]+)",
    "credential in URL": r"\b(?:https?|postgres|redis)://[^\s/:@]+:[^\s/@]+@",
    "credential assignment": r"(?im)^\s*(?:export\s+)?[a-z][\w]*(?:_token|_secret|_password|_private_key|_api_key)\s*=\s*[\"']?[a-z0-9+/=_-]{16,}",
    "user path": r"(?:/(?:Users|Volumes|volume\d+)/[^/\s]+|(?:^|\s)/home/[^/\s]+/|[A-Za-z]:\\Users\\[^\\]+)",
    "internal DNS": r"(?i)\b[a-z\d.-]+\.(?:lan|internal|ts\.net)(?=[:/\s'\"\x60]|$)",
}
IP = re.compile(r"(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])")
IPV6 = re.compile(r"(?i)(?<![\w:])(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):[0-9a-f:]*:[0-9a-f:]+(?![\w:])")
FORBIDDEN = {".p8", ".key", ".pem", ".p12", ".db", ".sqlite", ".mp4", ".mov", ".heic", ".tgz", ".zip", ".pyc"}
LOCAL = {".git", "node_modules", ".local", "data", "output", "__pycache__"}
CARRIER = ipaddress.ip_network((1681915904, 10))

def scan(root, private_words):
    patterns = {name: re.compile(rx) for name, rx in RULES.items()}
    if private_words:
        # Keep identities in an operator-owned file outside the distribution.
        pieces = [r"(?<![A-Za-z0-9])" + re.escape(w) + r"(?![A-Za-z0-9])"
                  if w.isascii() and w.isalnum() else re.escape(w) for w in private_words if w]
        if pieces:
            patterns["private identifier"] = re.compile("|".join(pieces), re.I)
    count = issues = 0
    for directory, dirs, files in os.walk(root):
        base = Path(directory)
        links = [d for d in dirs if (base / d).is_symlink()]
        dirs[:] = sorted(d for d in dirs if d not in LOCAL and d not in links)
        for name in sorted(files + links):
            p = base / name
            rel = p.relative_to(root)
            count += 1
            if (p.is_symlink() or name == ".developer-key" or name.startswith(".env") and name != ".env.example"
                    or p.suffix.lower() in FORBIDDEN or not p.is_file()):
                print(f"{rel}: forbidden file")
                issues += 1
                continue
            try:
                lines = p.read_text(encoding="utf-8").splitlines()
            except UnicodeError:
                print(f"{rel}: unreviewed binary")
                issues += 1
                continue
            for number, line in enumerate([str(rel), *lines]):
                labels = [label for label, pattern in patterns.items() if pattern.search(line)]
                for match in (*IP.finditer(line), *IPV6.finditer(line)):
                    try:
                        addr = ipaddress.ip_address(match.group())
                    except ValueError:
                        continue
                    if not (addr.is_loopback or addr.is_unspecified or addr.is_global or addr.is_multicast):
                        labels.append("private IP")
                    elif addr in CARRIER:
                        labels.append("private IP")
                if labels:
                    print(f"{rel}:{number}: {', '.join(set(labels))}")
                    issues += 1
    print(f"{count} files checked, {issues} findings")
    return int(bool(issues or not count))

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--identifiers", type=Path, help="external JSON array of private names/domains")
    args = parser.parse_args()
    words = json.loads(args.identifiers.read_text()) if args.identifiers else []
    sys.exit(scan(args.root, words))

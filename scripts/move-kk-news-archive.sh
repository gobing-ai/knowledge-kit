#!/usr/bin/env bash
# Move date-stamped entries older than the cutoff out of the news workspace to the
# archive volume, keeping the original layout. Dry-run by default; pass --apply to move.
# usage: move-kk-news-archive.sh [YYYYMMDD cutoff, default 20261201] [--apply]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/.works/kk-news-generate"
DST="/Volumes/RTK9210-FLASH/Applications/knowledge-kit/kk-news-generate"
CUTOFF="20261201"

apply=0
for arg in "$@"; do
    case "$arg" in
        --apply) apply=1 ;;
        [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]) CUTOFF="$arg" ;;
        *) { echo "usage: $0 [YYYYMMDD cutoff] [--apply]" >&2; exit 2; } ;;
    esac
done
echo "cutoff: $CUTOFF"

[[ -d "$SRC" ]] || { echo "missing source: $SRC" >&2; exit 1; }
[[ -d "/Volumes/RTK9210-FLASH" ]] || { echo "archive volume not mounted" >&2; exit 1; }
[[ -d "$DST" ]] || { echo "create the destination first: $DST" >&2; exit 1; }

# Date stamp = first YYYYMMDD or YYYY-MM-DD in the entry name; no stamp = live shared file.
stamp() { printf '%s' "$1" | grep -oE '20[0-9]{2}-?[0-9]{2}-?[0-9]{2}' | head -1 | tr -d '-' || true; }

count=0
for entry in "$SRC"/*; do
    name="$(basename "$entry")"
    d="$(stamp "$name")"
    [[ -n "$d" && "$d" < "$CUTOFF" ]] || continue
    if [[ -e "$DST/$name" ]]; then
        echo "skip (already in destination): $name" >&2
        continue
    fi
    if ((apply)); then
        mv "$entry" "$DST/$name"
        echo "moved: $name"
    else
        echo "would move: $name"
    fi
    count=$((count + 1))
done

echo "entries: $count ($( ((apply)) && echo moved || echo 'dry-run, rerun with --apply' ))"

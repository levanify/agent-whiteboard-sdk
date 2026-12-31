#!/bin/bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd)
work=${WORK:-$(mktemp -d)}; old=${OLD:-$work/old}; mkdir -p "$work"
if [ ! -f "$work/old.bin" ]; then
  if [ ! -d "$old" ]; then
    mkdir -p "$old"; git -C "$root" archive 314adbdc9 | tar -x -C "$old"
    (cd "$old" && CI=true pnpm install --frozen-lockfile)
  fi
  node "$here/old.mjs" "$old" "$work/old.bin"
fi
node "$here/new.mjs" "$root" "$work/old.bin" "$@"
echo "The record is in $work. Say WORK=$work to use it again."

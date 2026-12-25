#!/usr/bin/env bash
# Runs bun with the given arguments on a Bun new enough for `bun lint`: the major.minor package.json's `packageManager` pins, or later.
# Looks on PATH, then in ~/.bun-versions/<version>/bin and ~/.bun/bin. `bun run lint` and the pre-commit hook share it.
# Before 1.5, `bun lint` runs the package's own `lint` script, so an older Bun must never reach the command.
set -eo pipefail

pin=$(sed -n 's/^ *"packageManager": "bun@\([0-9][0-9.]*\)".*/\1/p' "$(dirname "${BASH_SOURCE[0]}")/../package.json")
if [ -z "$pin" ]; then
  echo "package.json names no Bun in \"packageManager\" (\"bun@<version>\")." >&2
  exit 1
fi
IFS=. read -r need_major need_minor _ <<< "$pin"
found=none
for bun in "$(command -v bun || true)" "$HOME/.bun-versions/$pin/bin/bun" "$HOME/.bun/bin/bun"; do
  [ -x "$bun" ] || continue
  version=$("$bun" --version 2>/dev/null || true)
  [[ $version =~ ^([0-9]+)\.([0-9]+)\. ]] || continue
  if ((BASH_REMATCH[1] > need_major || (BASH_REMATCH[1] == need_major && BASH_REMATCH[2] >= need_minor))); then
    exec "$bun" "$@"
  fi
  found=$version
done

echo "This needs Bun $need_major.$need_minor or newer; found $found. Put Bun $pin on PATH, or at ~/.bun-versions/$pin/bin/bun beside the one you have." >&2
exit 1

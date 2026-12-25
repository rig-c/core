#!/usr/bin/env bash
# Rebuilds src/deflate.wasm, the deflate every PNG is written with (issue #1860).
#
#   bash scripts/deflate_wasm/build.sh <wasi-sdk 35.0 dir> [<zlib-ng source dir>]
#
# Source     zlib-ng 2.3.3 at the commit below, the one Bun 1.4.0 to 1.4.5 were
#            built with. Fetched by commit when no directory is given; a
#            directory that is given is used as it stands.
# Toolchain  wasi-sdk 35.0 (LLVM 23.1.6), unpacked from its release archive:
#            https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-35
# Output     src/deflate.wasm, written only when its sha256 is the one recorded
#            in deflate.wasm.sha256 beside this script. Anything else is left in
#            the work directory, named, and exits 1.
#
# The recorded hash was built on macOS arm64 and rebuilt there to the same
# bytes. A build on another host has not been compared.
#
# A module with other bytes is a decision, not a refresh: the selftest's
# `png-deflate` suite holds the output to Bun 1.4.5's, and a record that hashes
# PNG files depends on it.
set -euo pipefail

COMMIT=12731092979c6d07f42da27da673a9f6c7b13586
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "usage: bash scripts/deflate_wasm/build.sh <wasi-sdk 35.0 dir> [<zlib-ng source dir>]" >&2
  exit 2
fi
SDK=$1
if ! head -1 "$SDK/VERSION" | grep -q '^35\.0'; then
  echo "build.sh: $SDK is not wasi-sdk 35.0 (its VERSION file opens with: $(head -1 "$SDK/VERSION"))" >&2
  exit 2
fi

WORK=$(mktemp -d)
if [ $# -eq 2 ]; then
  Z=$2
else
  Z=$WORK/zlib-ng
  git init -q "$Z"
  git -C "$Z" fetch -q --depth 1 https://github.com/zlib-ng/zlib-ng.git "$COMMIT"
  git -C "$Z" checkout -q FETCH_HEAD
fi

# zlib-ng's configure step, for this one target.
GEN=$WORK/gen
mkdir -p "$GEN"
sed 's/@ZLIB_SYMBOL_PREFIX@//g' "$Z/zlib.h.in" > "$GEN/zlib.h"
sed -e 's/#ifdef HAVE_UNISTD_H /#if 1 /' -e 's/#ifdef NEED_PTRDIFF_T /#if 0 /' "$Z/zconf.h.in" > "$GEN/zconf.h"
printf '#ifndef ZLIB_NAME_MANGLING_H\n#define ZLIB_NAME_MANGLING_H\n#endif\n' > "$GEN/zlib_name_mangling.h"

FILES=()
for s in adler32 crc32 crc32_braid_comb deflate deflate_fast deflate_huff deflate_medium deflate_quick deflate_rle \
  deflate_slow deflate_stored insert_string insert_string_roll trees zutil \
  arch/generic/crc32_chorba_c arch/generic/adler32_c arch/generic/adler32_fold_c arch/generic/chunkset_c \
  arch/generic/compare256_c arch/generic/crc32_braid_c arch/generic/crc32_fold_c arch/generic/slide_hash_c; do
  FILES+=("$Z/$s.c")
done

# The kernels are picked when this is compiled, not when it runs: zlib-ng's
# run-time dispatch has no generic entry for this target and aborts. No LTO: it
# pulls in a WASI import, and the module has none.
"$SDK/bin/clang" --target=wasm32-wasip1 -O3 -mexec-model=reactor -Wl,--strip-all -Wl,--gc-sections \
  -DZLIB_COMPAT -DDISABLE_RUNTIME_CPU_DETECTION -DWITH_ALL_FALLBACKS \
  -DHAVE_ATTRIBUTE_ALIGNED -DHAVE_BUILTIN_ASSUME_ALIGNED -DHAVE_BUILTIN_CTZ -DHAVE_BUILTIN_CTZLL \
  -DHAVE_VISIBILITY_HIDDEN -DHAVE_POSIX_MEMALIGN \
  -I"$GEN" -I"$Z" -I"$Z/arch/generic" "${FILES[@]}" "$HERE/shim.c" "$HERE/arena.c" \
  -o "$WORK/deflate.wasm" -nostartfiles -Wl,--no-entry

sum() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
GOT=$(sum "$WORK/deflate.wasm")
WANT=$(cut -d' ' -f1 "$HERE/deflate.wasm.sha256")
if [ "$GOT" != "$WANT" ]; then
  echo "build.sh: built $GOT and the record is $WANT; src/deflate.wasm is unchanged, the build is $WORK/deflate.wasm" >&2
  exit 1
fi
cat "$WORK/deflate.wasm" > "$ROOT/src/deflate.wasm"
rm -rf "$WORK"
echo "src/deflate.wasm: $GOT, as recorded"

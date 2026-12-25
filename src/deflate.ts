/**
 * The deflate every PNG is written with, carried here so that a PNG's bytes do
 * not depend on the runtime (issue #1860).
 *
 * A runtime's zlib may change its output between releases while every pixel
 * stays the same, and Bun 1.5.0 did. A record that hashes PNG files then reads
 * a runtime upgrade as a changed picture. `deflate.wasm` is zlib-ng 2.3.3, the
 * library behind `deflateSync` in Bun 1.4.0 to 1.4.5, so it writes the bytes
 * those releases wrote. `scripts/deflate_wasm/build.sh` builds it, and the
 * selftest's `png-deflate` suite holds the file and its output.
 *
 * The module is a file beside this one, not text inside it: it is the build's
 * output byte for byte, so its recorded sha256 can be checked against the
 * package as shipped, and it is a quarter smaller than its base64. Compiling it
 * is synchronous because the PNG writer is.
 */
import { readFileSync } from 'node:fs';

interface DeflateModule {
  memory: WebAssembly.Memory;
  /** Frees everything `alloc` handed out. The memory itself never shrinks. */
  reset(): void;
  alloc(bytes: number): number;
  /** Output room for an input of this many bytes, worst case included. */
  bound(bytes: number): number;
  /** Bytes written, or a negative number for a failure. */
  deflate9(input: number, bytes: number, output: number, room: number): number;
}

let loaded: DeflateModule | null = null;

function load(): DeflateModule {
  const module = new WebAssembly.Module(readFileSync(new URL('./deflate.wasm', import.meta.url)));
  return new WebAssembly.Instance(module).exports as unknown as DeflateModule;
}

/**
 * `raw` as one zlib stream: level 9, 32 KB window, memLevel 8, default strategy,
 * in one call. The same bytes on every runtime and machine.
 *
 * The one instance is kept, and its memory stays at a little over twice the
 * largest input this process has deflated.
 */
export function deflate9(raw: Uint8Array): Uint8Array {
  loaded ??= load();
  const { memory, reset, alloc, bound, deflate9: run } = loaded;
  reset();
  const room = bound(raw.length) >>> 0;
  const input = alloc(raw.length) >>> 0;
  const output = alloc(room) >>> 0;
  if (input === 0 || output === 0) throw new Error(`deflate9: no memory for an input of ${raw.length} bytes`);
  // Views are taken after the allocations: growing the memory detaches older ones.
  new Uint8Array(memory.buffer, input, raw.length).set(raw);
  const written = run(input, raw.length, output, room);
  if (written < 0) throw new Error(`deflate9: the deflate failed on an input of ${raw.length} bytes (${written})`);
  return new Uint8Array(memory.buffer, output, written).slice();
}

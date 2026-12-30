import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, NAME, RUNTIME } from './package.ts';
import { OBSERVED_SYMBOLS } from './observed-symbols.ts';
import { DROPPED_ENTRIES, RENAME_PLANT, FORK_ERROR_MODULE, TYPE_LEAK_ENTRIES } from './plant-targets.ts';

/**
 * The surface a dependant may import (issue #859): each `exports` key rigc
 * names, and the file it has to land on in the install. RELEASING.md *The
 * import surface* is where this is stated as a promise; this is where it is
 * checked, including exact file and executable entries (issue #1668).
 */
export const NAMED_EXPORTS: Record<string, string> = {
  "./plate": "tools/plate.ts",
  "./font5x7": "tools/font5x7.ts",
  "./transform": "src/transform.ts",
  "./render": "src/render.ts",
  "./render-shared": "src/render_read.ts",
  "./png": "src/png.ts",
  "./compile": "src/compile.ts",
  "./rig": "src/rig.ts",
  "./mesh": "src/mesh.ts",
  "./errors": "src/errors.ts",
  "./meshcompare": "src/meshcompare.ts",
  "./core": "src/core/entry.ts",
  "./runtime": "src/runtime/index.ts",
  "./cli": "cli.ts",
  "./package.json": "package.json",
  "./LICENSE": "LICENSE",
  "./bin/rigc": "bin/rigc.cjs",
  "./tools/png_probe": "tools/png_probe.mjs",
  "./deformgen": "src/deformgen.ts",
  "./environment": "src/environment.ts",
  "./motion": "src/motion.ts",
  "./passthrough": "src/passthrough.ts",
  "./stop": "src/stop.ts",
  "./meshrasters": "src/meshrasters.ts",
  "./seam": "src/seam.ts",
  "./folds": "src/folds.ts",
  "./model": "src/model.ts"
};

interface ImportSurfaceRow {
  /** The `exports` key, e.g. `./plate`. */
  entry: string;
  /** The bare specifier for this package, e.g. `rig-c/plate`. */
  spec: string;
  /** The third column of RELEASING.md *The import surface*. */
  needs: string;
  /** True when the third column states the entry needs `nothing` installed beside the package. */
  needsNothing: boolean;
}

/**
 * The entry table in RELEASING.md *The import surface*, read from the document
 * so the list of runtime-free entries is never copied by hand (issue #1679).
 */
function readImportSurfaceTable(): ImportSurfaceRow[] {
  // A Windows checkout writes CRLF; the table is read in LF (issue #1680's windows leg).
  const text = readFileSync(join(ROOT, 'RELEASING.md'), 'utf8').replace(/\r\n/g, '\n');
  const section = /(?:^|\n)#### The import surface\n([\s\S]*?)(?=\n#{2,4} )/.exec(text)?.[1] ?? '';
  const table = /\|\s*entry\s*\|\s*named by\s*\|\s*needs installed beside the package\s*\|\n\|\s*---\s*\|\s*---\s*\|\s*---\s*\|\n((?:\|[^\n]+\n)+)/.exec(section)?.[1] ?? '';
  const rows: ImportSurfaceRow[] = [];
  for (const line of table.trim().split('\n')) {
    if (line.trim() === '') continue;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    const entryMatch = /^`[^`/]+\/(.+)`$/.exec(cells[0] ?? '');
    if (cells.length !== 3 || entryMatch === null) {
      throw new Error(`install_smoke: malformed row in RELEASING.md *The import surface*: ${line}`);
    }
    const subpath = entryMatch[1];
    const needs = cells[2];
    rows.push({
      entry: `./${subpath}`,
      spec: `${NAME}/${subpath}`,
      needs,
      needsNothing: /^nothing(?:$|[;,. ])/.test(needs),
    });
  }
  return rows;
}
const IMPORT_SURFACE = readImportSurfaceTable();
export const NOTHING_ENTRIES = IMPORT_SURFACE.filter((row) => row.needsNothing);

// A plant aimed at something the table does not list would prove nothing about
// the table, so every target is held to it where it is declared — and an
// entry's rows have to agree on what it needs, or the probe without the
// runtime would hold one entry to two statements.
if (IMPORT_SURFACE.length === 0 || NOTHING_ENTRIES.length === 0) {
  throw new Error('install_smoke: RELEASING.md *The import surface* table yielded no runtime-free entries');
}
for (const key of new Set([...Object.keys(NAMED_EXPORTS), ...IMPORT_SURFACE.map((row) => row.entry)])) {
  if (!(key in NAMED_EXPORTS) || !IMPORT_SURFACE.some((row) => row.entry === key)) {
    throw new Error(`install_smoke: RELEASING.md *The import surface* and NAMED_EXPORTS disagree on ${key}`);
  }
}
if (OBSERVED_SYMBOLS.find((row) => row.entry === RENAME_PLANT.entry)?.values[RENAME_PLANT.symbol] === undefined) {
  throw new Error(`install_smoke: RENAME_PLANT names ${RENAME_PLANT.symbol} through ${RENAME_PLANT.entry}, which OBSERVED_SYMBOLS does not list`);
}
for (const [plant, entry] of Object.entries(DROPPED_ENTRIES)) {
  if (!OBSERVED_SYMBOLS.some((row) => row.entry === entry) || !(entry in NAMED_EXPORTS)) {
    throw new Error(`install_smoke: the plant ${plant} drops ${entry}, which is not a named entry OBSERVED_SYMBOLS lists`);
  }
}
if (OBSERVED_SYMBOLS.find((row) => row.entry === './errors')?.values.CompileError === undefined || NAMED_EXPORTS['./rig'] !== FORK_ERROR_MODULE) {
  throw new Error(`install_smoke: fork-compile-error forks the CompileError ${FORK_ERROR_MODULE} throws, and OBSERVED_SYMBOLS has to list CompileError through ./errors and NAMED_EXPORTS map ./rig to ${FORK_ERROR_MODULE}`);
}
for (const entry of TYPE_LEAK_ENTRIES) {
  if (!NOTHING_ENTRIES.some((row) => row.entry === entry)) {
    throw new Error(`install_smoke: type-leak-render-core expects ${entry} in NOTHING_ENTRIES`);
  }
}
for (const row of OBSERVED_SYMBOLS) {
  const other = OBSERVED_SYMBOLS.find((r) => r.entry === row.entry && r.needsRuntime !== row.needsRuntime);
  if (other !== undefined) throw new Error(`install_smoke: OBSERVED_SYMBOLS states ${row.entry} both needs and does not need ${RUNTIME} (${row.observed}; ${other.observed})`);
  const surface = IMPORT_SURFACE.find((s) => s.entry === row.entry);
  if (surface === undefined || row.needsRuntime === surface.needsNothing) {
    throw new Error(`install_smoke: OBSERVED_SYMBOLS (${row.entry} needsRuntime=${String(row.needsRuntime)}) disagrees with RELEASING.md *The import surface* (${surface?.needs ?? 'absent'})`);
  }
}

/**
 * The deep paths a dependant was observed importing before the map existed —
 * rig-parts, on 2026-09-27 — now refused by the 3.0 exact map.
 * They are also inside the private-path refusal sweep in the exports probe; they are named here
 * so reopening them is seen by the negative control.
 */
export const PRIVATE_DEEP_PATHS: Record<string, string> = {
  [`${NAME}/tools/plate.ts`]: 'tools/plate.ts',
  [`${NAME}/tools/font5x7.ts`]: 'tools/font5x7.ts',
  [`${NAME}/src/transform.ts`]: 'src/transform.ts',
  [`${NAME}/cli.ts`]: 'cli.ts',
};

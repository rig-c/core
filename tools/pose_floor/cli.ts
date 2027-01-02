/**
 * CLI entrypoint for `tools/pose_floor.ts`.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deriveFloor, detailBands, floorTable, searchLine } from './report.ts';
import { floorCell, floorCorpusPresent, floorSlots, loadFloorScenes } from './runner.ts';
import { FLOOR_EXAMPLE, FLOOR_SIZES, FLOOR_TEXTURES, type FloorCell, type FloorTexture } from './types.ts';

function parseFlags(argv: readonly string[]): Map<string, string> {
  const flags = new Map<string, string>();
  const known = new Set(['from', 'examples', 'sizes', 'textures', 'json']);
  for (let i = 0; i < argv.length; i += 2) {
    const raw = argv[i];
    if (!raw.startsWith('--')) throw new Error(`pose_floor: expected --flag, got "${raw}"`);
    const key = raw.slice(2);
    if (!known.has(key)) throw new Error(`pose_floor: unknown flag "${raw}"`);
    const val = argv[i + 1];
    if (val === undefined || val.startsWith('--')) throw new Error(`pose_floor: ${raw} needs a value`);
    if (flags.has(key)) throw new Error(`pose_floor: ${raw} given twice`);
    flags.set(key, val);
  }
  return flags;
}

export function poseFloorMain(argv: string[]): void {
  const flags = parseFlags(argv);
  // `--from a.json,b.json` re-reads grids this tool wrote — one run per texture
  // level is how it is parallelised — and prints the table and the floor.
  const from = flags.get('from');
  if (from !== undefined) {
    const paths = from.split(',').filter((p) => p.length > 0);
    if (paths.length === 0) throw new Error('--from: expected at least one JSON file path');
    const cells = paths.flatMap((path) => {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as { cells?: unknown };
      if (!Array.isArray(parsed.cells)) throw new Error(`--from ${path}: missing cells array`);
      return parsed.cells as FloorCell[];
    });
    for (const line of floorTable(cells)) console.log(line);
    console.log('');
    for (const line of detailBands(cells)) console.log(line);
    console.log('');
    console.log(`floor: ${JSON.stringify(deriveFloor(cells))}`);
    // A grid written before the column existed has no `missed`, and saying 0
    // for it would be a measurement nobody took.
    if (cells.every((c) => typeof c.missed === 'number' && Number.isFinite(c.missed))) {
      const failed = cells.reduce((n, c) => n + c.trials.length - c.found, 0);
      console.log(`missed by the search: ${cells.reduce((n, c) => n + c.missed, 0)} of ${failed} failed trials`);
      for (const c of cells) if (c.missed > 0) console.log(`  ${c.texture} ${c.size}px: ${c.trials.filter((t) => t.missed).map((t) => `${t.frame} ${t.slot}`).join(', ')}`);
      // The trace columns arrived with issue #877; a grid written before them
      // has no refinement to show, and inventing one would be the same fault.
      for (const c of cells) {
        for (const t of c.trials) if (t.missed && Array.isArray(t.search)) console.log(`    ${c.texture} ${c.size}px ${t.frame} ${t.slot}: ${searchLine(t)}`);
      }
    }
    return;
  }
  const root = resolve(flags.get('examples') ?? 'examples');
  if (!floorCorpusPresent(root)) {
    console.error(`pose_floor: no ${FLOOR_EXAMPLE} export under ${root} — run \`bun run fetch-examples\``);
    process.exit(2);
  }
  const rawSizes = (flags.get('sizes') ?? FLOOR_SIZES.join(',')).split(',');
  const sizes = rawSizes.map((token) => {
    const trimmed = token.trim();
    const n = trimmed === '' ? NaN : Number(trimmed);
    if (!Number.isFinite(n) || n <= 0) throw new Error(`--sizes: invalid size "${token}" (expected finite positive number)`);
    return n;
  });
  const textures = (flags.get('textures') ?? FLOOR_TEXTURES.join(',')).split(',') as FloorTexture[];
  for (const t of textures) if (!FLOOR_TEXTURES.includes(t)) throw new Error(`--textures: unknown level "${t}"`);
  const { posable, scenes } = loadFloorScenes(root);
  const slots = new Map(scenes.map((s) => [s.name, floorSlots(posable, s)]));
  for (const s of scenes) console.log(`  ..    ${s.name}: ${slots.get(s.name)?.join(', ')}`);
  const work = mkdtempSync(join(tmpdir(), 'rigc-pose-floor-'));
  const cells: FloorCell[] = [];
  try {
    for (const texture of textures) {
      for (const size of sizes) {
        const cell = floorCell(posable, scenes, slots, size, texture, work);
        cells.push(cell);
        const n = cell.trials.length;
        console.log(
          `  ${texture.padEnd(6)} ${String(size).padStart(4)}px  texture ${cell.meanTexture.toFixed(4)}  ` +
            `found ${cell.found}/${n}  wrong ${cell.wrong}  ambiguous ${cell.ambiguous}  refused ${cell.refused}  missed ${cell.missed}`,
        );
        for (const t of cell.trials) {
          if (t.outcome === 'found') continue;
          const l = t.legibility;
          if (l === null) {
            console.log(`           ${t.outcome.padEnd(9)} ${t.frame} ${t.slot}: nothing inside the window`);
            continue;
          }
          console.log(
            `           ${t.outcome.padEnd(9)} ${t.frame} ${t.slot}: off ${t.error === null ? 'n/a' : t.error.toFixed(1)}px, ` +
              `${l.width}x${l.height} texture ${l.texture} opaque ${l.opaqueShare}, ${l.candidates} candidate(s), ` +
              `best ${l.best} next ${l.next ?? 'none'}, truth ${t.truthResidual.toFixed(5)}${t.missed ? ' — MISSED by the search' : ''}`,
          );
          console.log(`             search: ${searchLine(t)}`);
        }
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const out = flags.get('json');
  if (out !== undefined) writeFileSync(out, `${JSON.stringify({ sizes, textures, cells }, null, 2)}\n`);
}

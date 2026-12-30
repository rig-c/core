import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FrameSetDirError, SEGMENT_MAX, pathSegment } from '../../../src/render_shared.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import type { Say } from './spelling.ts';

/**
 * The mapping's table (issue #1744), copied from `@rig-c/parts`' statement of `diagnosticSegment` (rig-c/parts#1364)
 * and widened: [name, suffix, the segment]. The first rows are safe names, which map to themselves byte for byte.
 */
const SEGMENT_TABLE: ReadonlyArray<readonly [string, string, string]> = [
  ['idle', '', 'idle'],
  ['idle', '@24fps', 'idle@24fps'],
  ['VANE_HALF', '', 'VANE_HALF'],
  ['a.b-c+d@e_0', '', 'a.b-c+d@e_0'],
  ['console', '', 'console'],
  ['a:turn', '', 'a~003aturn'],
  ['a:turn', '@24fps', 'a~003aturn@24fps'],
  ['..', '', '.~002e'],
  ['tail.', '', 'tail~002e'],
  ['con.txt', '', '~0063on.txt'],
  ['con.', '', 'con~002e'],
  ['COM1', '', '~0043OM1'],
  ['~', '', '~007e'],
  ['a b ', '', 'a~0020b~0020'],
  ['a/b\\c', '', 'a~002fb~005cc'],
  ['\u{1F600}', '', '~d83d~de00'],
  ['é', '', '~00e9'],
];

/** `map` against the table, and against the two refusals: an empty name, and a segment one past `SEGMENT_MAX` with its suffix. */
function segmentFaults(map: (name: string, suffix: string) => string): string[] {
  const faults: string[] = [];
  const attempt = (name: string, suffix: string): { got: string } | { refused: string } => {
    try {
      return { got: map(name, suffix) };
    } catch (err) {
      if (err instanceof FrameSetDirError) return { refused: err.message };
      throw err;
    }
  };
  for (const [name, suffix, want] of SEGMENT_TABLE) {
    const read = attempt(name, suffix);
    if ('refused' in read) faults.push(`${JSON.stringify(name)} + ${JSON.stringify(suffix)} was refused: ${read.refused}`);
    else if (read.got !== want) faults.push(`${JSON.stringify(name)} + ${JSON.stringify(suffix)} maps to ${JSON.stringify(read.got)}, the table says ${JSON.stringify(want)}`);
  }
  const fits = 'x'.repeat(SEGMENT_MAX - '@24fps'.length);
  const fitRead = attempt(fits, '@24fps');
  if ('refused' in fitRead) faults.push(`a segment of exactly ${SEGMENT_MAX} characters was refused: ${fitRead.refused}`);
  for (const [name, suffix, says] of [['', '', '""'], [`${fits}x`, '@24fps', String(SEGMENT_MAX + 1)]] as const) {
    const read = attempt(name, suffix);
    if (!('refused' in read)) faults.push(`${name.length === 0 ? 'an empty name' : `a segment of ${SEGMENT_MAX + 1} characters`} was not refused (mapped to ${JSON.stringify(read.got.slice(0, 40))})`);
    else if (!read.refused.includes(says)) faults.push(`the refusal of ${name.length === 0 ? 'an empty name' : `a segment of ${SEGMENT_MAX + 1} characters`} does not say ${says}: ${read.refused}`);
  }
  return faults;
}

/** Every frame-set directory the tracked render-hash base names: a safe name already, so the mapping must leave each as it is. */
function renderHashBaseSetDirs(): string[] | string {
  const path = join(ROOT, 'tools/render_hashes.base.json');
  if (!existsSync(path)) return `no ${path}`;
  const base = JSON.parse(readFileSync(path, 'utf8')) as { recipes?: Array<{ files?: Array<{ path: string }> }> };
  const dirs = new Set<string>();
  for (const recipe of base.recipes ?? []) for (const file of recipe.files ?? []) {
    const parts = file.path.split('/');
    if (parts.length > 2) dirs.add(parts[1]);
  }
  return dirs.size === 0 ? `${path} names no frame-set directory` : [...dirs].sort();
}

export function checkSegments(say: Say): void {
  // RN11 — issue #1744: the mapping is parts' table, a safe name maps to itself, every folder the tracked render-hash
  // base names is unchanged, and three planted mappings — none, case-folding, a final dot kept — are each red.
  {
    const probes = segmentFaults(pathSegment);
    const baseDirs = renderHashBaseSetDirs();
    if (typeof baseDirs === 'string') probes.push(baseDirs);
    else for (const dir of baseDirs) if (pathSegment(dir) !== dir) probes.push(`render-hash base folder ${JSON.stringify(dir)} maps to ${JSON.stringify(pathSegment(dir))}`);
    const plants: ReadonlyArray<readonly [string, (name: string, suffix: string) => string]> = [
      ['no mapping', (name, suffix) => name + suffix],
      ['case-folding', (name, suffix) => pathSegment(name.toLowerCase(), suffix)],
      ['a final dot kept', (name, suffix) => (name.endsWith('.') ? pathSegment(name.slice(0, -1)) + '.' + suffix : pathSegment(name, suffix))],
    ];
    const plantSaid: string[] = [];
    for (const [label, map] of plants) {
      const said = segmentFaults(map);
      if (said.length === 0) probes.push(`the ${label} plant read clean`);
      else plantSaid.push(`${label}: ${said[0]}`);
    }
    const ok = probes.length === 0;
    say(
      'RN11_THE_MAPPING_IS_PARTS_AND_A_SAFE_NAME_IS_UNCHANGED',
      ok,
      probeDetail(
        ok,
        probes,
        `${SEGMENT_TABLE.length} rows and both refusals (an empty name, ${SEGMENT_MAX + 1} characters) as the table says; ${typeof baseDirs === 'string' ? 0 : baseDirs.length} render-hash base folders map to themselves; ` +
          `the plants are each red — ${plantSaid.join('; ')}`,
      ),
      'issue #1744: the mapping is the one @rig-c/parts ships, so the two never spell one name two ways — and a name that is already safe keeps its folder byte for byte, so no existing render moves',
    );
  }
}

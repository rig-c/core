/**
 * Floor derivation and markdown formatting helpers for `tools/pose_floor.ts`.
 */
import {
  FLOOR_DETAIL_LADDER,
  FLOOR_FAIL_RATE,
  FLOOR_MIN_TRIALS,
  FLOOR_TEXTURES,
  type DerivedFloor,
  type FloorCell,
  type FloorOutcome,
  type FloorTrial,
} from './types.ts';

/** A trial's `detail`: its texture times the material box's longest side, part pixels. What `src/pose.ts` reports. */
export function trialDetail(t: FloorTrial): number {
  return t.legibility === null ? 0 : t.legibility.texture * Math.max(t.legibility.width, t.legibility.height);
}

/**
 * The floor, read off a grid's TRIALS: the LARGEST rung of `FLOOR_DETAIL_LADDER`
 * such that the trials under it were found at most `FLOOR_FAIL_RATE` of the
 * time, over at least `FLOOR_MIN_TRIALS` of them. `null` when no rung does.
 */
export function deriveFloor(cells: FloorCell[]): DerivedFloor | null {
  if (cells.length === 0) return null;
  const trials = cells.flatMap((c) => c.trials);
  const span = Math.min(...cells.map((c) => c.size));
  const share = (ts: FloorTrial[]): number => (ts.length === 0 ? 0 : ts.filter((t) => t.outcome === 'found').length / ts.length);
  const round = (n: number): number => Math.round(n * 1000) / 1000;
  let best: DerivedFloor | null = null;
  for (const detail of FLOOR_DETAIL_LADDER) {
    const under = trials.filter((t) => trialDetail(t) < detail);
    const over = trials.filter((t) => trialDetail(t) >= detail);
    if (under.length < FLOOR_MIN_TRIALS || share(under) > FLOOR_FAIL_RATE) continue;
    best = { span, detail, rateBelow: round(share(under)), under: under.length, rateAbove: round(share(over)), over: over.length };
  }
  return best;
}

/** Found / total per band of `detail`, the table §11.5 derives the floor from. */
export function detailBands(cells: FloorCell[]): string[] {
  const trials = cells.flatMap((c) => c.trials);
  const edges = [0, ...FLOOR_DETAIL_LADDER, Infinity];
  const lines = ['| detail | found | ambiguous | wrong | refused |', '| --- | --- | --- | --- | --- |'];
  for (let i = 0; i < edges.length - 1; i++) {
    const band = trials.filter((t) => trialDetail(t) >= edges[i] && trialDetail(t) < edges[i + 1]);
    if (band.length === 0) continue;
    const n = (o: FloorOutcome): number => band.filter((t) => t.outcome === o).length;
    const label = i === 0 ? `under ${edges[1]}` : edges[i + 1] === Infinity ? `${edges[i]} and over` : `${edges[i]}–${edges[i + 1]}`;
    lines.push(`| ${label} | ${n('found')}/${band.length} | ${n('ambiguous')} | ${n('wrong')} | ${n('refused')} |`);
  }
  return lines;
}

/** The grid as a markdown table, one row per texture level — what AUTHORING §11.5 carries. */
export function floorTable(cells: FloorCell[]): string[] {
  const sizes = [...new Set(cells.map((c) => c.size))].sort((a, b) => a - b);
  const lines = [
    `| texture level (mean) | ${sizes.map((s) => `${s} px`).join(' | ')} |`,
    `| --- | ${sizes.map(() => '---').join(' | ')} |`,
  ];
  for (const texture of FLOOR_TEXTURES) {
    const level = cells.filter((c) => c.texture === texture);
    if (level.length === 0) continue;
    const details = level.flatMap((c) => c.trials.map(trialDetail));
    const range = details.length === 0 ? 'detail n/a' : `detail ${(details.reduce((a, b) => a + b, 0) / details.length).toFixed(2)}`;
    const cellText = (size: number): string => {
      const c = level.find((x) => x.size === size);
      if (c === undefined) return '—';
      const n = c.trials.length;
      const tail = [c.ambiguous ? `${c.ambiguous} amb` : '', c.refused ? `${c.refused} ref` : '', c.wrong ? `${c.wrong} wrong` : '']
        .filter((x) => x !== '')
        .join(', ');
      return `${c.found}/${n}${tail === '' ? '' : ` (${tail})`}`;
    };
    lines.push(`| \`${texture}\` (${range}) | ${sizes.map(cellText).join(' | ')} |`);
  }
  return lines;
}

/** One trial's refinement on one line: per level the truth's rank (`x` = not carried), its offset, and whether the level preferred it. */
export function searchLine(t: FloorTrial): string {
  const levels = t.search.map((l) => {
    const cmp = l.truth < 0 || l.best < 0 ? 'truth=n/a' : l.truth < l.best ? 'truth<best' : 'truth>=best';
    return `L${l.level} #${l.rank}${l.carried ? '' : 'x'} ${l.distance.toFixed(1)}px ${cmp}`;
  });
  const p = t.polish;
  const tail =
    p === null
      ? 'no polish'
      : `polish ${p.steps} step(s), ${p.escapes} escape(s)${p.clamped ? ', clamped' : ''}, end ${p.end} vs truth ${p.truth}`;
  return `${levels.join(' · ')} · ${tail}`;
}

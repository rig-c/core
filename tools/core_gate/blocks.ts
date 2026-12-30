import { compareSelected } from '../pose_oracle/compare.ts';
import type { OracleDocument } from '../pose_oracle.ts';
import { UV_TOL } from './options.ts';
import { type SteppedRow, GATE_BLOCKS, type GateBlock, type AnimationVerdict, type BlockVerdict, type SkinRun } from './schema.ts';

/** An animation's verdicts before any block is judged: every block SKIP. */
const unjudged = (name: string): AnimationVerdict => ({ name, bones: 'SKIP', slots: 'SKIP', drawOrder: 'SKIP', attachments: 'SKIP', clips: 'SKIP', clipped: 'SKIP', uvs: 'SKIP', events: 'SKIP', why: null });

/** Each posed block of one pair of dumps judged alone — the core's side with every other posed block left out — and each animation's verdict on each sample block. */
export function judgeBlocks(spine: OracleDocument, core: OracleDocument, tol: { xy: number; m: number }): { blocks: Record<GateBlock, { verdict: BlockVerdict; why: string | null; worst?: number }>; animations: Map<string, AnimationVerdict> } {
  const blocks = {} as Record<GateBlock, { verdict: BlockVerdict; why: string | null; worst?: number }>;
  const perAnimation = new Map<string, AnimationVerdict>();
  for (const block of GATE_BLOCKS) {
    const why = core.absent?.find((x) => x[0] === block)?.[1];
    if (why !== undefined) {
      blocks[block] = { verdict: 'SKIP', why };
      continue;
    }
    // The page UVs are judged at tolerance 0 on the grid (issue #967): a UV off by one grid step is a different texel on a page of 10⁶ or more.
    const alone = compareSelected(spine, core, block.endsWith('.uvs') ? UV_TOL : tol, block);
    const worst = Math.max(alone.worstXy, alone.worstM, alone.worstVertex);
    blocks[block] = alone.identical ? { verdict: 'IDENTICAL', why: null, worst } : { verdict: 'DIFF', why: alone.first, worst };
    if (block.startsWith('animations.')) {
      const field = block.slice('animations.'.length) as SampleField;
      for (const row of alone.rows) {
        if (row.name === '(setup)') continue;
        const v = perAnimation.get(row.name) ?? unjudged(row.name);
        const verdict: BlockVerdict = row.findings.length === 0 ? 'IDENTICAL' : 'DIFF';
        v[field] = verdict;
        if (verdict === 'DIFF' && v.why === null) v.why = row.findings[0];
        perAnimation.set(row.name, v);
      }
    }
  }
  for (const a of core.animations ?? []) if (!perAnimation.has(a.name)) perAnimation.set(a.name, unjudged(a.name));
  return { blocks, animations: perAnimation };
}

// The grid comparison allows one unit for UVs, the isolated UV comparison allows none.
export function firstBlockDiff(blocks: SkinRun['blocks']): string | null {
  const block = GATE_BLOCKS.find((b) => blocks[b].verdict === 'DIFF');
  return block === undefined ? null : blocks[block].why ?? block;
}

type SampleField = 'bones' | 'slots' | 'drawOrder' | 'attachments' | 'clips' | 'clipped' | 'uvs' | 'events';

/**
 * A block the merged run (`--skin all`) leaves out and EVERY per-skin run
 * poses is judged by the per-skin runs (issue #932): the merged view's
 * absence was then about merging — a placeholder several skins fill, whose
 * winner is the Spine file's skin order — and every state a runtime is
 * actually in was compared. It reads DIFF when any skin's does, else
 * IDENTICAL, and says it was judged per skin; each animation's verdict on a
 * sample block is taken the same way. A block some skin's run leaves out
 * too stays SKIP with the merged run's reason.
 */
export function promotePerSkin(blocks: Record<GateBlock, { verdict: BlockVerdict; why: string | null; worst?: number }>, perAnimation: Map<string, AnimationVerdict>, runs: readonly SkinRun[]): void {
  for (const block of GATE_BLOCKS) {
    if (blocks[block].verdict !== 'SKIP' || runs.some((k) => k.blocks[block].verdict === 'SKIP')) continue;
    const red = runs.find((k) => k.blocks[block].verdict === 'DIFF');
    const judged = `judged per skin (${runs.map((k) => `${k.skin} ${k.blocks[block].verdict}`).join(', ')}); the merged view leaves it out — ${blocks[block].why}`;
    blocks[block] = red === undefined ? { verdict: 'IDENTICAL', why: judged } : { verdict: 'DIFF', why: `--skin ${JSON.stringify(red.skin)}: ${red.blocks[block].why}` };
    if (!block.startsWith('animations.')) continue;
    const field = block.slice('animations.'.length) as SampleField;
    for (const [name, v] of perAnimation) {
      const theirs = runs.map((k) => k.animations.find((a) => a.name === name));
      const diff = theirs.find((a) => a !== undefined && a[field] === 'DIFF');
      v[field] = diff !== undefined ? 'DIFF' : theirs.every((a) => a !== undefined && a[field] === 'IDENTICAL') ? 'IDENTICAL' : v[field];
      if (diff !== undefined && v.why === null) v.why = diff.why;
    }
  }
}

/**
 * The row's stepped verdict with its per-skin runs (issue #932): DIFF when any
 * skin's is; a merged SKIP every skin's run judged IDENTICAL reads IDENTICAL,
 * saying so; otherwise the merged run's.
 */
export function combineStepped(merged: SteppedRow, runs: readonly SkinRun[]): SteppedRow {
  if (runs.length === 0) return merged;
  const red = runs.find((k) => k.stepped.verdict === 'DIFF');
  if (merged.verdict !== 'DIFF' && red !== undefined) return { ...merged, verdict: 'DIFF', why: `--skin ${JSON.stringify(red.skin)}: ${red.stepped.why}` };
  if (merged.verdict === 'SKIP' && runs.every((k) => k.stepped.verdict === 'IDENTICAL')) {
    return { ...merged, verdict: 'IDENTICAL', why: `judged per skin (${runs.map((k) => `${k.skin} IDENTICAL`).join(', ')}); the merged view leaves it out — ${merged.why}`, boneSamples: merged.boneSamples + runs.reduce((n, k) => n + k.stepped.boneSamples, 0) };
  }
  return merged;
}

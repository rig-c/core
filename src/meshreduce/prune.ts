import { accept } from './accepted.ts';
import { clipHole, tryOperation } from './attempt.ts';
import { canonicalise } from './canonical.ts';
import { chordsForRun } from './lines.ts';
import type { ReductionReaders } from './measure.ts';
import { removalOf } from './removal.ts';
import { refusalText, type PhaseEnd, type Refusal, type Run } from './state.ts';
import { edgeLoad } from './weights.ts';

/**
 * Issue #1283 (`removalOrder: 'deformation-load'`): the surviving, unprotected source vertices in the order a pass
 * attempts their single removals — ascending by the predicted load of each removal, the largest `edgeLoad` over the
 * edges its re-triangulated hole adds (0 when it adds none), a removal `removalOf` cannot make ranked Infinity; ties
 * by source index. Nothing is measured and nothing is counted as a candidate: one `removalOf` per vertex and one
 * sort. The plant `order-descending` ranks the loads the other way.
 */
function loadOrder(run: Run): { order: number[]; load: Map<number, number> } {
  const { work } = run;
  const load = new Map<number, number>();
  const order: number[] = [];
  for (let v = 0; v < work.nSource; v++) {
    if (!work.alive[v] || run.protectedVertices.has(v)) continue;
    const step = removalOf(clipHole, work, v, run.edgeAudit, chordsForRun(run, [v]));
    let most = 0;
    if ('blocked' in step) most = Infinity;
    else for (const [a, b] of step.added()) most = Math.max(most, edgeLoad(work, a, b));
    load.set(v, most);
    order.push(v);
  }
  const sign = run.plant === 'order-descending' ? -1 : 1;
  order.sort((p, q) => {
    const lp = load.get(p)!;
    const lq = load.get(q)!;
    if (lp !== lq) return lp < lq ? -sign : sign;
    return p - q;
  });
  return { order, load };
}

/**
 * The surviving source vertices on the current outline, walked the way the source's own hull listing turns (the
 * canonical order's hull) — the order a boundary run follows.
 */
function outlineWalk(run: Run): number[] {
  const canon = canonicalise(run.work, run.sourceTurn, run.boneRank);
  return canon.order.slice(0, canon.mesh.hull);
}

/**
 * Remove surviving source vertices in ascending source index, pass after pass,
 * taking a step only when every structural condition and every required row
 * holds after it. Ends when a pass takes no step, or when the budget is spent.
 *
 * With `boundaryRuns` (issue #1279) each pass first sweeps the boundary runs:
 * for each surviving, unprotected source-hull vertex in ascending source index,
 * the runs starting at it and following the outline the way the source hull is
 * listed, longest first — `maxVertices` down to 2, never leaving fewer than three
 * outline vertices, every member a surviving, unprotected source-hull vertex —
 * each one candidate; the first taken ends that start's sweep, and the sweep
 * goes on to the next index over the outline the run left. Then the pass's
 * single removals, exactly as without the field.
 */
export function removeVertices(run: Run, readers: ReductionReaders): PhaseEnd {
  const { work, input } = run;
  const runs = run.plant === 'runs-without-opt-in' ? { maxVertices: 2 } : input.boundaryRuns;
  const byLoad = input.removalOrder === 'deformation-load' || run.plant === 'order-without-opt-in';
  const hull = input.source.hull;
  let lastBlock: { refusal: Refusal; what: string } | null = null;
  const lastName = (): string => (lastBlock === null ? '' : `${refusalText(lastBlock.refusal)}, ${lastBlock.what}`);
  let pass = 0;
  for (;;) {
    let taken = 0;
    let tried = 0;
    pass++;
    if (run.kept !== null) run.kept.attempts = new Map();
    if (runs !== undefined) {
      let walk: number[] | null = null;
      for (let s = 0; s < hull; s++) {
        if (!work.alive[s] || run.protectedVertices.has(s)) continue;
        walk ??= outlineWalk(run);
        const at = walk.indexOf(s);
        if (at === -1) continue;
        for (let r = Math.min(runs.maxVertices, walk.length - 3); r >= 2; r--) {
          const members: number[] = [];
          for (let i = 0; i < r; i++) {
            const v = walk[(at + i) % walk.length];
            if (v >= hull || !work.alive[v] || run.protectedVertices.has(v)) break;
            members.push(v);
          }
          if (members.length < r) continue;
          if (run.steps >= input.budget.maxCandidates) return { kind: 'budget' };
          run.steps++;
          tried++;
          const block = tryOperation(run, readers, members, false);
          if (run.observe !== null) run.observe({ step: run.steps, kind: 'boundary-run', sourceVertices: [...members], refusedBy: block === null ? null : () => refusalText(block), decidedByFloor: typeof block === 'function' && block.decidedByFloor, pass, predictedLoad: null });
          if (block === null) {
            taken++;
            walk = null;
            if (accept(run, 'boundary-run', members)) return { kind: 'replayed' };
            break;
          }
          lastBlock = { refusal: block, what: `removing source vertices ${members.join(', ')} as one boundary run` };
        }
      }
    }
    // Issue #1326: line runs, under the same opt-in — each line in declared order, each start in its listed order, the
    // runs of 2 to `maxVertices` consecutive kept line vertices from it, longest first, never an open line's end or a
    // protected vertex, never leaving a closed line fewer than three. The first taken ends that start's sweep.
    if (runs !== undefined && run.lines !== null) {
      for (const line of run.lines.lines) {
        for (const s of line.vertices) {
          if (run.plant === 'line-sweep-counts-steps') run.steps++;
          if (!work.alive[s] || run.protectedVertices.has(s)) continue;
          const chain = line.vertices.filter((v) => work.alive[v]);
          const at = chain.indexOf(s);
          const most = line.closed ? Math.min(runs.maxVertices, chain.length - 3) : Math.min(runs.maxVertices, chain.length - 1 - at);
          for (let r = most; r >= 2; r--) {
            const members: number[] = [];
            for (let i = 0; i < r; i++) {
              const v = chain[(at + i) % chain.length];
              if (run.protectedVertices.has(v)) break;
              members.push(v);
            }
            if (members.length < r) continue;
            if (run.steps >= input.budget.maxCandidates) return { kind: 'budget' };
            run.steps++;
            tried++;
            const block = tryOperation(run, readers, members, false, 'line-run');
            if (run.observe !== null) run.observe({ step: run.steps, kind: 'line-run', sourceVertices: [...members], refusedBy: block === null ? null : () => refusalText(block), decidedByFloor: typeof block === 'function' && block.decidedByFloor, pass, predictedLoad: null });
            if (block === null) {
              taken++;
              if (accept(run, 'line-run', members)) return { kind: 'replayed' };
              break;
            }
            lastBlock = { refusal: block, what: `removing source vertices ${members.join(', ')} of line "${line.name}" as one line run` };
          }
        }
      }
    }
    // Issue #1283: with the load order the pass's singles are ranked once, here, over the mesh the runs left; without
    // it they are every source index ascending, exactly as before the field.
    const ranked = byLoad ? loadOrder(run) : null;
    const singles = ranked === null ? null : ranked.order;
    for (let i = 0, end = singles === null ? work.nSource : singles.length; i < end; i++) {
      const v = singles === null ? i : singles[i];
      if (!work.alive[v] || run.protectedVertices.has(v)) continue;
      if (run.steps >= input.budget.maxCandidates) return { kind: 'budget' };
      run.steps++;
      tried++;
      const block = tryOperation(run, readers, [v], false);
      if (run.observe !== null) run.observe({ step: run.steps, kind: 'removal', sourceVertices: [v], refusedBy: block === null ? null : () => refusalText(block), decidedByFloor: typeof block === 'function' && block.decidedByFloor, pass, predictedLoad: ranked === null ? null : ranked.load.get(v)! });
      if (block === null) {
        taken++;
        if (accept(run, 'removal', [v])) return { kind: 'replayed' };
      } else {
        lastBlock = { refusal: block, what: `removing source vertex ${v}` };
        if (run.kept !== null) run.kept.attempts.set(v, block);
        if (run.hooks?.plant === 'veto-ends-search' && typeof block === 'string' && block.startsWith('MQ_SKINNING_RESIDUAL')) return { kind: 'stuck', constraint: lastName() };
      }
    }
    if (taken === 0) {
      // A pass that took nothing left the working mesh as it found it, so a refusal the floor decided is measured
      // now in the state it was decided in.
      if (run.kept !== null) run.kept.final = { pass, refusals: new Map([...run.kept.attempts].map(([v, r]) => [v, refusalText(r)])) };
      const kept = run.lines === null ? '' : ", or an open line's end or a vertex two lines list";
      const constraint = tried === 0 ? `protect: every surviving source vertex is protected (protect.hull, protect.vertices, protect.edges, protect.regionBoundaries or a weightJump edge${kept})` : lastName();
      return { kind: 'stuck', constraint };
    }
  }
}

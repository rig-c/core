import { MeshError, r6 } from '../mesh/geometry.ts';
import { distanceToSegment } from '../mesh/polygon.ts';
import { earClip } from '../mesh/triangulation.ts';
import type { MeasureRow } from '../meshquality/contract/evidence.ts';
import type { SourceMesh } from '../meshquality/contract/geometry.ts';
import { canonicalWalk, canonicalise, turnedFromSmallest } from './canonical.ts';
import { auditEdgeSet, pairKey } from './edges.ts';
import { chordsForRun, lineStructure, touchedLines } from './lines.ts';
import { lineRowsOf, measureAgainstTargets, type ReductionReaders } from './measure.ts';
import { removalOf, runRemovalOf } from './removal.ts';
import { followSkinning, settleSkinning, skinningTrial, skinningVeto } from './skinning.ts';
import { refusalText, type AttemptRecord, type Canonical, type FloorAudit, type FloorRefusal, type Pt, type Refusal, type Run, type SkinningInspection } from './state.ts';
import { firstBlockingRow, rowName } from './targets.ts';
import { weightJump } from './weights.ts';

export function clipHole(polygon: Array<[number, number]>): number[] | string {
  try {
    return earClip(polygon);
  } catch (err) {
    if (!(err instanceof MeshError)) throw err;
    return err.message;
  }
}

/**
 * Issue #1309: the current outline's canonical walk (`canonicalWalk`), read once per working mesh — the triangles are
 * replaced, never edited in place, whenever the mesh changes, so the array read off is what the cache is keyed by.
 */
function currentWalk(run: Run): number[] {
  if (run.walk === null || run.walk.triangles !== run.work.triangles) run.walk = { triangles: run.work.triangles, walk: canonicalWalk(run.work, run.sourceTurn).walk };
  return run.walk.walk;
}

/**
 * The deviation floor read before any structure is built for the attempt (issue #1309): `deviationFloor` over the
 * outline the candidate would have — the current walk less the removed vertices, turned as `canonicalise` turns it
 * (`turnedFromSmallest`) — rather than over the canonical candidate. Whenever the structure passes, the candidate's
 * outline is that walk, so the two are the same polygon in the same order and the same number; when it does not, the
 * attempt is refused whatever the floor reads, and the reader is shown the structure's reason (`floorRefusal`). 0, the
 * floor of nothing, when no removed vertex is a source-hull vertex (the walk is then not read) or when fewer than three
 * would remain, which no passing structure leaves. `turned` reports whether the walk was walked the other way.
 */
function earlyFloor(run: Run, vertices: readonly number[]): { floor: number; turned: boolean } {
  const hull = run.input.source.hull;
  if (!vertices.some((v) => v < hull)) return { floor: 0, turned: false };
  const rest = currentWalk(run).filter((id) => !vertices.includes(id));
  if (rest.length < 3) return { floor: 0, turned: false };
  const outline = turnedFromSmallest(run.work, rest, run.sourceTurn);
  const turned = outline.length > 2 && outline[1] !== rest[(rest.indexOf(outline[0]) + 1) % rest.length];
  return { floor: floorOver(run, outline.map((id) => run.work.pos[id]), vertices), turned };
}

/**
 * The deviation floor (issue #1279): the furthest any removed source-hull vertex lies from the candidate's outline.
 * `MQ_BOUNDARY_DEVIATION` is the symmetric Hausdorff distance between that outline and the source hull, and its
 * backward half evaluates every source-hull vertex's distance to the outline exactly, so the row's value is at least
 * this — a step whose floor is over the bound fails that row whatever else it measures. The distance is
 * `distanceToSegment` over the candidate's hull edges, the function and polygon the row reads.
 */
function deviationFloor(run: Run, mesh: SourceMesh, vertices: readonly number[]): number {
  return floorOver(run, mesh.points.slice(0, mesh.hull), vertices);
}

/** `deviationFloor` over an outline given as its points in walk order — the one loop both floors read. */
function floorOver(run: Run, poly: readonly Pt[], vertices: readonly number[]): number {
  let floor = 0;
  for (const v of vertices) {
    if (v >= run.input.source.hull) continue;
    const p = run.work.pos[v];
    let d = Infinity;
    for (let i = 0; i < poly.length; i++) d = Math.min(d, distanceToSegment(p, poly[i], poly[(i + 1) % poly.length]));
    floor = Math.max(floor, d);
  }
  return floor;
}

/**
 * The margin the floor has to clear the bound by before it refuses without measuring: ten units of the `r6` grid
 * the row's value is put on, far above any difference the order the row walks an edge in can make to a distance.
 */
const FLOOR_MARGIN = 1e-5;

/**
 * The structure of one operation, as every attempt builds it: the removal or run made (or its structural reason),
 * condition (b) over the edges it adds, the working mesh set to it, the protected edges looked up, and the canonical
 * candidate. Null-free: either the reason the structure refuses the operation — the working mesh as it was — or the
 * canonical candidate with the working mesh holding it and the `undo` that restores it.
 */
function structureOf(run: Run, vertices: readonly number[]): string | { canon: Canonical; undo: () => void } {
  const { work, input } = run;
  // Issue #1326: what a line asks of the structure — enough of it kept, its chord through each removed vertex an edge
  // of the hole's triangulation, and every consecutive pair of its kept vertices an edge after the step.
  const touched = run.lines === null ? [] : touchedLines(run, vertices);
  if (touched.length > 0) {
    const structural = lineStructure(run, vertices, touched);
    if (structural !== null) return structural;
  }
  const chordsFor = touched.length === 0 ? null : chordsForRun(run, vertices);
  const step = vertices.length === 1 ? removalOf(clipHole, work, vertices[0], run.edgeAudit, chordsFor) : runRemovalOf(clipHole, work, vertices, run.edgeAudit, chordsFor);
  if ('blocked' in step) return step.blocked;
  const jump = input.protect.weightJump;
  if (jump !== null) {
    for (const [a, b] of step.added()) {
      if (a < work.nSource && b < work.nSource && run.sourceEdges.has(pairKey(a, b, work.nSource))) continue;
      const d = weightJump(work, a, b);
      if (d > jump) return `weightJump (b): the new edge ${a}–${b} joins weight vectors ${r6(d)} apart, over ${jump}`;
    }
  }
  const was = { triangles: work.triangles };
  work.triangles = step.triangles;
  for (const v of vertices) work.alive[v] = false;
  const undo = (): void => {
    work.triangles = was.triangles;
    for (const v of vertices) work.alive[v] = true;
  };
  // Issue #1307: the triangulation's edge set is built only when a protected edge is looked up in it, keyed by number.
  if (run.protectedEdges.length > 0) {
    const n = work.alive.length;
    const edges = new Set<number>();
    for (const t of work.triangles) for (let k = 0; k < 3; k++) edges.add(pairKey(t[k], t[(k + 1) % 3], n));
    if (run.edgeAudit !== null) auditEdgeSet(run.edgeAudit, edges, work.triangles, n, vertices);
    for (const [a, b] of run.protectedEdges) {
      if (!edges.has(pairKey(a, b, n))) {
        undo();
        return `protect (a): the protected source edge ${a}–${b} is no longer an edge`;
      }
    }
  }
  if (touched.length > 0 && run.plant !== 'line-join-unchecked') {
    const n = work.alive.length;
    const edges = new Set<number>();
    for (const t of work.triangles) for (let k = 0; k < 3; k++) edges.add(pairKey(t[k], t[(k + 1) % 3], n));
    for (const li of touched) {
      const line = run.lines!.lines[li];
      const chain = line.vertices.filter((v) => work.alive[v]);
      const pairs = line.closed ? chain.length : chain.length - 1;
      for (let k = 0; k < pairs; k++) {
        const a = chain[k];
        const b = chain[(k + 1) % chain.length];
        if (!edges.has(pairKey(a, b, n))) {
          undo();
          return `line "${line.name}" (a): the consecutive kept line vertices ${a}–${b} are no longer joined by an edge`;
        }
      }
    }
  }
  try {
    return { canon: canonicalise(work, run.sourceTurn, run.boneRank), undo };
  } catch (err) {
    if (!(err instanceof MeshError)) throw err;
    undo();
    return `outline: ${err.message}`;
  }
}

/**
 * The refusal the early floor makes (issue #1309), through #1279's thunk: read, it measures the attempt in full in the
 * state it was tried in and returns that path's name — the structure's reason when the structure refuses it, else the
 * rows'. `late`, when an observer or the floor audit asked for it, is what the structure and the floor read off the
 * canonical candidate gave: it decides `decidedByFloor` as the path before the issue decided it, and — with an
 * observer and no floor audit — its structural reason is the name returned, built once rather than twice (the edge
 * audit counts every list it builds). Under the floor audit the thunk always runs the full path, which is what the
 * audit holds equal to the structure's reason.
 */
function floorRefusal(run: Run, readers: ReductionReaders, vertices: readonly number[], floor: number, limit: number, late: { structural: string } | { floor: number } | null): FloorRefusal {
  const members = [...vertices];
  const said = late !== null && 'structural' in late && run.floorAudit === null ? late.structural : null;
  const refusal = (() => {
    if (run.floorAudit?.plant === 'refusal-named-by-the-floor') return `MQ_BOUNDARY_DEVIATION: the deviation floor ${r6(floor)} is over ${run.input.targets.maxBoundaryDeviation}`;
    if (said !== null) return said;
    const measured = tryOperation(run, readers, members, true);
    if (measured === null) {
      // Unreachable while the floor is a floor: the step was refused on a bound its own rows then pass. Loud,
      // because the run already went on as if it had been refused.
      throw new Error(`the deviation floor refused removing ${members.join(', ')}, which the rows accept`);
    }
    return refusalText(measured);
  }) as FloorRefusal;
  refusal.decidedByFloor = late === null || ('floor' in late && late.floor > limit);
  return refusal;
}

/** The path before issue #1309 for one attempt, read beside the early floor: the structure's reason, or the floor read off the canonical candidate. The working mesh is left as it was. */
function lateOf(run: Run, vertices: readonly number[]): { structural: string } | { floor: number } {
  const built = structureOf(run, vertices);
  if (typeof built === 'string') return { structural: built };
  const floor = deviationFloor(run, built.canon.mesh, vertices);
  built.undo();
  return { floor };
}

/** The floor audit's comparison where the structure passes: the two floors bit for bit, and the decision at `FLOOR_MARGIN`. */
function auditFloors(audit: FloorAudit, run: Run, vertices: readonly number[], early: { floor: number; turned: boolean }, late: number, refusedEarly: boolean): void {
  audit.compared++;
  if (early.turned) audit.turned++;
  const lateRefuses = late > run.input.targets.maxBoundaryDeviation + FLOOR_MARGIN;
  if (!Object.is(early.floor, late)) audit.differences.push(`removing ${vertices.join(', ')}: the early floor reads ${early.floor} and the floor off the canonical candidate ${late}`);
  else if (refusedEarly !== lateRefuses) audit.differences.push(`removing ${vertices.join(', ')}: the early floor ${refusedEarly ? 'refused' : 'passed'} at ${early.floor}, which the floor off the canonical candidate ${lateRefuses ? 'refuses' : 'passes'} at the bound ${run.input.targets.maxBoundaryDeviation} + FLOOR_MARGIN`);
}

/**
 * One operation — a single removal, or a boundary run of two or more — tried: null when it was taken (the working
 * mesh then holds it), else what refused it (the working mesh as it was). `full` measures every candidate that
 * reaches the rows; otherwise a candidate whose deviation floor is over the bound by `FLOOR_MARGIN` is refused
 * without the measurement, by a thunk that measures it when its name is read. Since issue #1309 the floor is read
 * before the structure is built (`earlyFloor`); an attempt it refuses is not built at all unless an observer or the
 * floor audit asks what the path before would have decided.
 */
export function tryOperation(run: Run, readers: ReductionReaders, vertices: readonly number[], full: boolean, kind: AttemptRecord['kind'] = vertices.length > 1 ? 'boundary-run' : 'removal'): Refusal | null {
  const { input } = run;
  const floored = !full && run.plant !== 'measure-every-candidate' && !(vertices.length > 1 && run.plant === 'run-skips-rows');
  const audit = run.floorAudit;
  let early: { floor: number; turned: boolean } | null = null;
  if (floored) {
    const limit = input.targets.maxBoundaryDeviation + (run.plant === 'floor-half-a-pixel-short' ? -0.5 : FLOOR_MARGIN);
    early = earlyFloor(run, vertices);
    if (audit !== null) audit.attempts++;
    if (early.floor > limit) {
      const late = run.observe !== null || audit !== null ? lateOf(run, vertices) : null;
      const refusal = floorRefusal(run, readers, vertices, early.floor, limit, late);
      if (audit !== null && late !== null) {
        audit.refused++;
        if ('structural' in late) {
          audit.refusedStructurally++;
          const said = refusal();
          if (said !== late.structural) audit.differences.push(`removing ${vertices.join(', ')}: the early refusal reads "${said.slice(0, 80)}" where the structure refuses first with "${late.structural.slice(0, 80)}"`);
          if (refusal.decidedByFloor) audit.differences.push(`removing ${vertices.join(', ')}: refused by the structure first, yet the observer would read decidedByFloor`);
        } else {
          auditFloors(audit, run, vertices, early, late.floor, true);
        }
      }
      return refusal;
    }
  }
  // Issue #1326: the rows of the lines the operation touches, read before any structure is built — they read nothing
  // but the line vertices' positions, which the operation fixes, so this is the row itself and not a bound on it, and
  // a refusal here is the one the measurement would make. Read, the refusal names what the full path names.
  const touched = run.lines === null || run.plant === 'line-rows-unread' ? [] : touchedLines(run, vertices);
  let lineRows: MeasureRow[] = [];
  if (floored && touched.length > 0) {
    const structural = lineStructure(run, vertices, touched);
    if (structural !== null) return structural;
    lineRows = lineRowsOf(readers.lineDeviationRows, run, vertices, touched);
    const short = run.plant === 'line-early-short' ? 0.5 : 0;
    if (lineRows.some((r) => r.state !== 'pass' || (short > 0 && r.value! > r.bound!.value - short))) {
      const members = [...vertices];
      const refusal = (() => {
        const measured = tryOperation(run, readers, members, true, kind);
        if (measured === null) throw new Error(`a line row refused removing ${members.join(', ')}, which the full path accepts`);
        return refusalText(measured);
      }) as FloorRefusal;
      refusal.decidedByFloor = true;
      return refusal;
    }
  }
  const built = structureOf(run, vertices);
  if (typeof built === 'string') return built;
  const { canon, undo } = built;
  if (audit !== null && early !== null) auditFloors(audit, run, vertices, early, deviationFloor(run, canon.mesh, vertices), false);
  const phase: SkinningInspection['phase'] = kind;
  if (vertices.length > 1 && run.plant === 'run-skips-rows') {
    followSkinning(run, phase);
    return null;
  }
  const measured = measureAgainstTargets(readers.quality, run, canon.mesh, 'candidate');
  if (touched.length > 0 && lineRows.length === 0) lineRows = lineRowsOf(readers.lineDeviationRows, run, vertices, touched);
  const blocking =
    firstBlockingRow(measured, run.input.targets.artFit, lineRows) ??
    (run.plant === 'amplitude-gates-steps' ? ((measured.candidates[0]?.geometry?.rows ?? []).find((r) => (r.code === 'MQ_DEFORM_LOAD' || r.code === 'MQ_ALLOCATION_CONTRAST') && r.state === 'undeclared') ?? null) : null);
  if (blocking !== null) {
    undo();
    return rowName(blocking);
  }
  // Issue #1295: every required row passes, so the candidate has no reversed or degenerate triangle; now the residual
  // against the original source. A veto is a refusal like any other: the mesh and the carried state as they were.
  if (run.skinning !== null) {
    const reading = skinningTrial(run, () => canon.mesh, readers.skinning.residual);
    const veto = skinningVeto(run.skinning, reading);
    if (veto !== null) {
      undo();
      settleSkinning(run, false, phase, reading);
      return veto;
    }
    settleSkinning(run, true, phase, reading);
  }
  return null;
}

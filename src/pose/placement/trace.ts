import { type Plate } from '../../../tools/plate.ts';
import { coarseCellResidual, DEG } from '../coarse.ts';
import { normaliseDegrees, residualAt, type Candidate } from '../objective.ts';
import { type Level, type Samples } from '../pixels.ts';
import { type PoseTrace, type PoseTraceCandidate, type PoseTraceLevel, type PoseTraceStep } from '../types.ts';

export function describeLevel(
  subject: { part: Plate; name: string; anchorX: number; anchorY: number },
  level: Level,
  plate: Plate,
  s: Samples,
  li: number,
  keep: number,
  smooth: boolean,
  seeds: Candidate[],
  paths: { start: number; steps: PoseTraceStep[] }[],
  polished: Candidate[],
  candidates: Candidate[],
  probe: PoseTrace['probe'],
  coarse: { samples: Samples; rotations: number[] } | null,
): PoseTraceLevel {
  const { part, name, anchorX, anchorY } = subject;
  const ou = part.width / 2 - anchorX;
  const ov = part.height / 2 - anchorY;
  const said = (c: Candidate): PoseTraceCandidate => {
    const cos = Math.cos(c.rotDeg * DEG) * c.scale;
    const sin = Math.sin(c.rotDeg * DEG) * c.scale;
    return {
      x: c.cx * level.reduction + ou * cos - ov * sin,
      y: c.cy * level.reduction + ou * sin + ov * cos,
      rotationDeg: normaliseDegrees(c.rotDeg),
      scale: c.scale,
      residual: c.residual,
    };
  };
  let probeResidual: number | null = null;
  if (probe !== undefined) {
    const q = probe;
    const cos = Math.cos(q.rotationDeg * DEG) * q.scale;
    const sin = Math.sin(q.rotationDeg * DEG) * q.scale;
    const at: Candidate = {
      cx: (q.x - (ou * cos - ov * sin)) / level.reduction,
      cy: (q.y - (ou * sin + ov * cos)) / level.reduction,
      rotDeg: q.rotationDeg,
      scale: q.scale,
      residual: 0,
    };
    probeResidual = residualAt(level, plate, s, at, smooth);
  }
  return {
    part: name,
    level: li,
    reduction: level.reduction,
    keep,
    seeds: seeds.map(said),
    starts: paths.map((p) => p.start),
    paths: paths.map((p) => p.steps),
    polished: polished.map(said),
    out: candidates.map(said),
    probeResidual,
    coarseRotations:
      coarse !== null
        ? {
            ladder: coarse.rotations.slice(),
            residuals: seeds.map((seed) =>
              coarse.rotations.map((rotDeg) => coarseCellResidual(level, coarse.samples, seed.scale, rotDeg, seed.cx, seed.cy)),
            ),
          }
        : null,
  };
}

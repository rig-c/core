import { basename } from 'node:path';
import { POSE_SPEC, type PoseReport } from '../pose.ts';
import { ChainFitError, type ChainFitAnchorVerdict } from './contract.ts';
import type { PartState } from './parts.ts';
import type { PartPlace } from './visibility.ts';

/** One part's anchor-pass answer, in the shape the walk needs it. */
interface AnchorEntry {
  place: PartPlace;
  verdict: ChainFitAnchorVerdict;
}

export function validateAnchorReport(path: string, parsed: unknown): PoseReport {
  const report = parsed as PoseReport;
  if (report?.spec !== POSE_SPEC) {
    throw new ChainFitError(
      `${path} declares spec ${JSON.stringify(report?.spec ?? null)}; --anchor takes a ${POSE_SPEC} report, ` +
        'which is what `rigc pose --out` writes',
    );
  }
  if (!Array.isArray(report.parts)) throw new ChainFitError(`${path} carries no parts array`);
  for (const [i, part] of report.parts.entries()) {
    if (typeof part?.part !== 'string' || !part.part) {
      throw new ChainFitError(`${path} parts[${i}].part is ${String(part?.part)}; expected a part name`);
    }
    const p = part.placement;
    if (p === null) continue;
    const where = `anchor "${part.part}".placement`;
    if (!p || typeof p !== 'object') {
      throw new ChainFitError(`${where} is ${String(p)}; expected a placement object or null`);
    }
    for (const field of ['x', 'y', 'rotationDeg', 'scale', 'residual', 'unexplained'] as const) {
      const value = p[field];
      if (!Number.isFinite(value)) {
        throw new ChainFitError(`${where}.${field} is ${String(value)}; expected a finite number`);
      }
    }
    if (p.scale <= 0) throw new ChainFitError(`${where}.scale is ${p.scale}; expected a positive scale`);
    for (const field of ['residual', 'unexplained'] as const) {
      if (p[field] < 0 || p[field] > 1) {
        throw new ChainFitError(`${where}.${field} is ${p[field]}; expected a number in [0, 1]`);
      }
    }
  }

  // Retain the file reader's existing shape, geometry and evidence refusal order.
  const placed = new Map<string, number>();
  for (const [i, part] of report.parts.entries()) {
    if (part.placement === null) continue;
    const where = `${path} parts[${i}]`;
    const ambiguous: unknown = part.ambiguous;
    if (typeof ambiguous !== 'boolean') {
      const actual = typeof ambiguous === 'number' ? String(ambiguous) : JSON.stringify(ambiguous);
      throw new ChainFitError(`${where}.ambiguous is ${actual}; expected a boolean for placed part ${JSON.stringify(part.part)}`);
    }
    const key = basename(part.part);
    const prior = placed.get(key);
    if (prior !== undefined) {
      throw new ChainFitError(
        `${where}.part is ${JSON.stringify(part.part)} with basename ${JSON.stringify(key)}, already used by placed parts[${prior}]; ` +
        'expected a unique basename among placed parts',
      );
    }
    const refusal: unknown = part.refusal;
    if (refusal !== null) {
      if (typeof refusal !== 'object' || Array.isArray(refusal)) {
        const actual = refusal === undefined ? 'undefined' : JSON.stringify(refusal);
        throw new ChainFitError(
          `${where}.refusal is ${actual}; expected null or a { reason, detail } object for placed part ${JSON.stringify(part.part)}`,
        );
      }
      const rec = refusal as Record<string, unknown>;
      if (typeof rec.reason !== 'string' || !rec.reason || typeof rec.detail !== 'string') {
        throw new ChainFitError(
          `${where}.refusal is ${JSON.stringify(refusal)}; expected null or a { reason, detail } object with string fields for placed part ${JSON.stringify(part.part)}`,
        );
      }
    }
    placed.set(key, i);
  }
  return report;
}

/** An anchor report folded into per-part entries, keyed by PNG file name. */
function anchorEntries(
  report: PoseReport,
  criterion: { maxResidual: number; maxUnexplained: number },
): Map<string, AnchorEntry> {
  const out = new Map<string, AnchorEntry>();
  for (const part of report.parts) {
    if (part.placement === null) continue;
    const p = part.placement;
    const eligible =
      part.refusal === null &&
      !part.ambiguous &&
      p.residual <= criterion.maxResidual &&
      p.unexplained <= criterion.maxUnexplained;
    out.set(basename(part.part), {
      place: { cx: p.x, cy: p.y, rotDeg: p.rotationDeg, scale: p.scale },
      verdict: { residual: p.residual, unexplained: p.unexplained, ambiguous: part.ambiguous, eligible },
    });
  }
  return out;
}

export function chooseAnchors(
  states: PartState[], anchorSource: 'pose' | 'file', anchorReport: PoseReport,
  criterion: { maxResidual: number; maxUnexplained: number },
) {
  const anchors = anchorEntries(anchorReport, criterion);

  const anchorForBone = new Map<string, { state: PartState; entry: AnchorEntry }>();
  for (const state of states) {
    if (state.plate === null) continue;
    const entry = anchors.get(basename(state.path));
    if (entry === undefined || !entry.verdict.eligible) continue;
    const held = anchorForBone.get(state.drawn.bone);
    // A bone carrying several drawn parts is anchored by the one the pass trusts
    // most, because they cannot all be right and the residual is the tie-break.
    if (held === undefined || entry.verdict.residual < held.entry.verdict.residual) {
      anchorForBone.set(state.drawn.bone, { state, entry });
    }
  }
  return { anchorSource, anchors, anchorForBone };
}

export type Anchors = ReturnType<typeof chooseAnchors>;

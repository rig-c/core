import { BONE_QUANTITIES, type BoneDistReport, type BoneQuantity, type SkeletonSize } from './report.ts';

/** How many bones the report's per-bone table shows before it says "and N more". */
export const BONE_TABLE_ROWS = 8;

/**
 * The conventions, as the report carries them. One list, quoted by the console
 * report and by the JSON, so the two can never state different ones.
 */
export function boneDistConventions(fps: number): string[] {
  return [
    'position — each bone\'s world origin RELATIVE TO ITS OWN SKELETON\'S ROOT, divided by that ' +
      "skeleton's OWN size (greatest root-to-bone distance in its setup pose), then the Euclidean " +
      'distance between the two. Unit: skeleton sizes. A different origin or a different unit is ' +
      'absorbed; a globally ROTATED rig is not, and arrives as a constant rotation on every bone.',
    'position, second clause — the size is a property of the WHOLE rig, so a candidate that moves the bone ' +
      'setting its size renormalises every position figure and the worst reading can land on a bone that did not ' +
      'move. That is why the header names the bone the size came from: read the two sizes first, and where they ' +
      'differ read the position column as a comparison of two rigs rather than as a per-bone error.',
    'rotation — |Δ getWorldRotationX()|, wrapped to ±180. Unit: degrees.',
    'scale — max(|Δ getWorldScaleX()|, |Δ getWorldScaleY()|). Dimensionless.',
    'linear — max(|Δa|, |Δb|, |Δc|, |Δd|) over the world matrix\'s linear part. Dimensionless and ' +
      'COMPLETE: rotation, scale and shear all live in those four numbers.',
    `frames — both sides sampled from t=0 at ${fps} fps over THEIR OWN durations, compared index by ` +
      'index over the shorter of the two. Every animation states both counts and both durations.',
    'frames, second clause — a STEPPED key sitting on a sampled time is a knife edge, and a difference in the last ' +
      'digit of that key time puts the two sides on opposite sides of the step. It reads as a whole step of ' +
      'difference on one bone at one frame while every other reading stays on the floor, and it VANISHES at a ' +
      'neighbouring rate. Before reading such a spike as a pose defect, re-run at another --fps: a real one is ' +
      'still there and a boundary one is not.',
    'aggregate — per bone: mean and worst over the compared frames. Per animation: the mean of the ' +
      'bone means, and the single worst (bone, frame). Nothing is combined across the four ' +
      'quantities, and there is no score.',
  ];
}

/** Positions are in skeleton sizes and run small; the others are not. */
const PLACES: Record<BoneQuantity, number> = { position: 6, rotation: 4, scale: 6, linear: 6 };

function fmt(q: BoneQuantity, n: number): string {
  return n.toFixed(PLACES[q]);
}

function sizeLine(label: string, size: SkeletonSize): string {
  const how = size.degenerate
    ? 'every bone sits on the root, so there is no length to divide by — POSITIONS ARE IN RAW UNITS'
    : `root \`${size.root}\` -> \`${size.farthest}\` in the setup pose`;
  return `  ${label.padEnd(11)}size ${size.size.toFixed(3)}  (${how})`;
}

export function boneDistLines(report: BoneDistReport, opts?: { allBones?: boolean }): string[] {
  const lines: string[] = [];
  lines.push(`  candidate  ${report.candidate.skeleton}`);
  lines.push(`  ..         atlas ${report.candidate.atlas}`);
  lines.push(`  reference  ${report.reference.skeleton}`);
  lines.push(`  ..         atlas ${report.reference.atlas}`);
  const c = report.correspondence;
  lines.push(
    `  bones      ${c.source} — ${c.pairs} pair(s) over ${report.candidate.bones} candidate and ` +
      `${report.reference.bones} reference bone(s)`,
  );
  if (c.candidateUnmatched.length > 0) lines.push(`  ⚠️ unmatched  ${c.candidateUnmatched.join(', ')}`);
  if (c.referenceUnpaired.length > 0) {
    lines.push(`  ⚠️ unpaired   ${c.referenceUnpaired.length} reference bone(s) no pair names: ${c.referenceUnpaired.join(', ')}`);
  }
  lines.push(`  shots      paired ${c.animations}; ${report.animations.length} compared`);
  if (c.candidateAnimationsUnmatched.length > 0) {
    lines.push(`  ⚠️ no reference animation for: ${c.candidateAnimationsUnmatched.join(', ')}`);
  }
  if (c.referenceAnimationsUnpaired.length > 0) {
    lines.push(`  ⚠️ reference animation nothing is paired with: ${c.referenceAnimationsUnpaired.join(', ')}`);
  }
  lines.push(`  sampling   ${report.fps} fps`);
  lines.push(sizeLine('candidate', report.candidate.size));
  lines.push(sizeLine('reference', report.reference.size));
  lines.push('');
  lines.push('  conventions — every figure below was measured under these');
  for (const line of report.conventions) lines.push(`    · ${line}`);
  lines.push('');

  for (const anim of report.animations) {
    const lengths =
      anim.candidateFrames === anim.referenceFrames
        ? `${anim.compared} frame(s)`
        : `${anim.compared} frame(s) compared of ${anim.candidateFrames} candidate / ${anim.referenceFrames} reference ` +
          '⚠️ the two shots are not the same length';
    lines.push(
      `  ${anim.candidate}${anim.candidate === anim.reference ? '' : ` vs ${anim.reference}`}  ${lengths}, ` +
        `${anim.candidateDuration.toFixed(3)}s vs ${anim.referenceDuration.toFixed(3)}s`,
    );
    for (const q of BONE_QUANTITIES) {
      const w = anim.worst[q];
      const where = w.frame < 0 ? 'nothing compared' : `bone \`${w.bone}\`, frame ${w.frame}`;
      lines.push(`      ${q.padEnd(9)} mean ${fmt(q, anim.means[q]).padEnd(11)} worst ${fmt(q, w.value).padEnd(11)} (${where})`);
    }
    const rows = [...anim.bones].sort((x, y) => y.position.worst - x.position.worst);
    const shown = opts?.allBones ? rows : rows.slice(0, BONE_TABLE_ROWS);
    if (shown.length > 0) {
      lines.push(`      per bone, worst position first${opts?.allBones ? '' : ` (${shown.length} of ${rows.length}; --all-bones for every row)`}`);
      lines.push(`        ${'bone'.padEnd(24)} ${'position'.padEnd(21)} ${'rotation'.padEnd(19)} ${'scale'.padEnd(21)} linear`);
      for (const bone of shown) {
        const name = bone.candidate === bone.reference ? bone.candidate : `${bone.candidate}->${bone.reference}`;
        lines.push(
          `        ${name.slice(0, 24).padEnd(24)} ` +
            `${`${fmt('position', bone.position.mean)}/${fmt('position', bone.position.worst)}`.padEnd(21)} ` +
            `${`${fmt('rotation', bone.rotation.mean)}/${fmt('rotation', bone.rotation.worst)}`.padEnd(19)} ` +
            `${`${fmt('scale', bone.scale.mean)}/${fmt('scale', bone.scale.worst)}`.padEnd(21)} ` +
            `${fmt('linear', bone.linear.mean)}/${fmt('linear', bone.linear.worst)}`,
        );
      }
      lines.push('        (mean/worst per cell)');
    }
    lines.push('');
  }

  lines.push('  worst over every compared frame of every shot');
  for (const q of BONE_QUANTITIES) {
    const w = report.worst[q];
    const where = w.frame < 0 ? 'nothing compared' : `\`${w.animation}\` bone \`${w.bone}\` frame ${w.frame}`;
    lines.push(`      ${q.padEnd(9)} ${fmt(q, w.value).padEnd(11)} (${where})`);
  }
  lines.push('');
  lines.push('  There is no score and no threshold: the four quantities answer different questions and');
  lines.push('  a mean of them would answer none. `docs/GATE.md` reads nothing from this table.');
  return lines;
}

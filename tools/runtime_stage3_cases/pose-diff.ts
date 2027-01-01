import type { RawPose } from '../../src/core/raw.ts';
import { DRAW_NONE, type RuntimePose } from '../../src/runtime/index.ts';

const sameFinite = (runtime: number, oracle: number | null): boolean =>
  Number.isFinite(oracle) && Object.is(runtime, oracle);

/** Exact finite doubles, including signed zeros, named by logical object. */
export function mismatch(p: RuntimePose, raw: RawPose): string | null {
  const { boneNames, slots, attachments } = p.model;
  if (raw.bones.length !== boneNames.length) return `bone table: runtime ${boneNames.length} rows, oracle ${raw.bones.length}`;
  if (raw.slots.length !== slots.length) return `slot table: runtime ${slots.length} rows, oracle ${raw.slots.length}`;
  p.computeVertices();
  for (let b = 0; b < raw.bones.length; b++) {
    const r = raw.bones[b];
    if (r?.name !== boneNames[b]) return `bone[${b}]: runtime "${boneNames[b]}", oracle ${r ? JSON.stringify(r.name) : 'missing'}`;
    const values = [r.a, r.b, r.c, r.d, r.worldX, r.worldY];
    for (let f = 0; f < 6; f++) if (!sameFinite(p.world[b * 6 + f], values[f])) return `bone ${r.name} ${'abcdXY'[f]}: runtime ${p.world[b * 6 + f]}, oracle ${values[f]}`;
  }
  let drawn = 0;
  for (const slot of p.drawOrder) {
    const at = attachments[p.shown[slot]];
    if (at === undefined || at.draw === DRAW_NONE || at.clip !== undefined) continue;
    const name = slots[slot].name;
    const draw = raw.drawn[drawn++];
    if (draw?.slot !== name) return `drawn[${drawn - 1}]: runtime slot "${name}", oracle slot ${draw ? JSON.stringify(draw.slot) : 'missing'}`;
    if (at.name !== draw.attachment) return `slot ${name}: runtime attachment "${at.name}", oracle "${draw.attachment}"`;
    if (draw.vertices.length !== at.count) return `slot ${name}: runtime ${at.count} vertex cells, oracle ${draw.vertices.length}`;
    for (let f = 0; f < at.count; f++) {
      const got = p.vertices[at.offset + f], expected = draw.vertices[f];
      if (!sameFinite(got, expected)) return `slot ${name}: vertex ${f}: runtime ${got}, oracle ${expected}`;
    }
  }
  if (drawn !== raw.drawn.length) return `drawn table: runtime ${drawn} rows, oracle ${raw.drawn.length}`;
  for (const [s, row] of raw.slots.entries()) {
    if (row?.[0] !== slots[s].name) return `slot[${s}]: runtime "${slots[s].name}", oracle ${row ? JSON.stringify(row[0]) : 'missing'}`;
    const [name, , red, green, blue, alpha] = row;
    const channels = [red, green, blue, alpha];
    for (let f = 0; f < 4; f++) {
      const got = p.light[s * 4 + f], expected = channels[f];
      if (!sameFinite(got, expected)) return `slot ${name}: colour ${f}: runtime ${got}, oracle ${expected}`;
    }
  }
  return null;
}

/** Plant silent false greens in the comparison itself without changing the fixture. */
export function poseDiffProblems(pose: RuntimePose, raw: RawPose): string[] {
  const problems: string[] = [];
  const clean = mismatch(pose, raw);
  if (clean !== null) return [`unplanted pose comparator: ${clean}`];
  const first = raw.drawn[0];
  if (raw.bones.length < 2 || raw.drawn.length < 2 || first.vertices.length < 2) {
    return ['pose comparator controls need two bones, two drawn slots and one vertex pair'];
  }
  const duplicateBone = { ...raw.bones[1], name: raw.bones[0].name };
  const duplicateSlot: typeof raw.slots[number] = [...raw.slots[1]];
  duplicateSlot[0] = raw.slots[0][0];
  const plants: Array<[label: string, planted: RawPose, expected: string]> = [
    ['missing bone row', { ...raw, bones: raw.bones.slice(0, -1) }, 'bone table:'],
    ['missing slot row', { ...raw, slots: raw.slots.slice(0, -1) }, 'slot table:'],
    ['duplicate bone key', { ...raw, bones: [raw.bones[0], duplicateBone, ...raw.bones.slice(2)] }, 'bone[1]:'],
    ['duplicate slot key', { ...raw, slots: [raw.slots[0], duplicateSlot, ...raw.slots.slice(2)] }, 'slot[1]:'],
    ['missing draw row', { ...raw, drawn: raw.drawn.slice(0, -1) }, 'oracle slot missing'],
    ['duplicate draw row', { ...raw, drawn: [first, ...raw.drawn.slice(0, -1)] }, 'drawn[1]:'],
    ['truncated vertex row', { ...raw, drawn: [{ ...first, vertices: first.vertices.slice(0, -2) }, ...raw.drawn.slice(1)] }, `slot ${first.slot}: runtime ${first.vertices.length} vertex cells`],
  ];
  for (const [label, planted, expected] of plants) {
    const diff = mismatch(pose, planted);
    if (!diff?.includes(expected)) problems.push(`pose comparator ${label}: expected "${expected}", got ${diff ?? 'IDENTICAL'}`);
  }
  const before = pose.world[0];
  try {
    for (const value of [NaN, Infinity]) {
      pose.world[0] = value;
      const planted = { ...raw, bones: [{ ...raw.bones[0], a: value }, ...raw.bones.slice(1)] };
      const expected = `bone ${raw.bones[0].name} a: runtime ${value}, oracle ${value}`;
      const diff = mismatch(pose, planted);
      if (diff !== expected) problems.push(`pose comparator: expected "${expected}", got ${diff ?? 'IDENTICAL'}`);
    }
  } finally {
    pose.world[0] = before;
    pose.computeVertices();
  }
  return problems;
}

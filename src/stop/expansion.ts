import { CompileError } from '../errors.ts';
import type { RigConstraint, RigIkConstraint, RigTransformConstraint } from '../rig/constraint-types.ts';
import { isObj } from '../rig/object.ts';
import type { RigBone } from '../rig/setup-types.ts';
import type { RigSpec } from '../rig/spec-types.ts';
import { firstLinkAngles } from './angles.ts';
import { checkStopAncestry, stopParents } from './ancestry.ts';
import { stopBounds } from './bounds.ts';
import { checkStopNames, readStops } from './declarations.ts';
import type { ReadStop, StopPlant, StopRange } from './types.ts';

/** The transform fields a drawn link copies from its link (the frame copies `x`, `y` and `length` only). */
const TWIN_FIELDS = ['length', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY', 'inherit'] as const;

const writes = (c: unknown, bone: string): boolean => {
  if (!isObj(c)) return false;
  if (c.type === 'physics') return c.bone === bone;
  if (c.type === 'ik' || c.type === 'transform' || c.type === 'path') return Array.isArray(c.bones) && c.bones.includes(bone);
  return false;
};

const clampOf = (name: string, source: string, target: string, lo: number, hi: number): RigTransformConstraint => ({
  name,
  type: 'transform',
  source,
  bones: [target],
  localSource: true,
  localTarget: true,
  clamp: true,
  properties: { rotate: { offset: lo, to: { rotate: { offset: lo, max: hi, scale: 1 } } } },
  mixRotate: 1,
});

/**
 * The rig spec with every `stops` entry expanded into the bones and constraints
 * it stands for, or the spec itself when it declares no `stops`.
 *
 * Bones: the frame immediately before the first link; the first link's `_rel`
 * and `_d` immediately after it; each lower link's `_d` immediately after that
 * link; the point after every other bone. Constraints: the aim immediately
 * before the last constraint that writes the first link, the copy and the first
 * clamp immediately after it, and each lower clamp immediately after the last
 * constraint that writes its link — so the frame is aimed before the link
 * swings, and every swing is copied and clamped before anything below it reads
 * the drawn link.
 *
 * The returned spec keeps `stops` as written, so `compile` can refuse a link a
 * motion-spec physics table also drives (that table is emitted after every rig
 * constraint, past the clamps); nothing emits it.
 */
export function expandStops(spec: RigSpec, where: string, plant: StopPlant = {}): RigSpec {
  const declared: unknown = spec.stops;
  if (declared === undefined) return spec;
  if (!Array.isArray(declared)) {
    throw new CompileError(`${where}: "stops" is ${JSON.stringify(declared)}; it is an array of { "chain", "links", "against", "at", "inward", "outward", "lower"? }`, 'CE_STOP_DECLARATIONS_ARRAY');
  }
  const authored = new Map<string, RigBone>();
  for (const bone of spec.bones) if (isObj(bone) && typeof bone.name === 'string') authored.set(bone.name, bone);
  const constraints = spec.constraints ?? [];

  const stops = readStops(declared, authored, where);
  checkStopNames(stops, authored, constraints);
  const parentOf = stopParents(stops, authored);
  checkStopAncestry(stops, parentOf);

  const lastWriter = (stop: ReadStop, k: number): number => {
    const link = stop.links[k];
    let at = -1;
    constraints.forEach((c, i) => {
      if (writes(c, link)) at = i;
    });
    if (at < 0) {
      throw new CompileError(
        `${stop.who}: links[${k}] "${link}" is written by no constraint of this rig spec — a stop holds a link something swings (a physics, ik, transform or path constraint in "constraints"), and its copy and clamp run right after that. A physics constraint in the motion spec's table is emitted after every rig constraint, past the clamp; declare it here`, 'CE_STOP_LINK_UNDRIVEN',
      );
    }
    return at;
  };

  const generated = new Map<string, RigBone>();
  const known = (name: string): RigBone | undefined => authored.get(name) ?? generated.get(name);
  const before = new Map<number, RigConstraint[]>();
  const after = new Map<number, RigConstraint[]>();
  const appended: RigConstraint[] = [];
  const queue = (map: Map<number, RigConstraint[]>, at: number, c: RigConstraint): void => {
    if (plant.appendConstraints) appended.push(c);
    else map.set(at, [...(map.get(at) ?? []), c]);
  };

  for (const stop of stops) {
    const { names, links } = stop;
    const link = authored.get(links[0]) as RigBone;
    const parent = link.parent as string;
    const { rotation, rest, sign, lo, hi } = firstLinkAngles(stop, parent, parentOf, authored, known, plant);

    const frame: RigBone = { name: names.frame, parent };
    if (link.x !== undefined) frame.x = link.x;
    if (link.y !== undefined) frame.y = link.y;
    if (link.length !== undefined) frame.length = link.length;
    frame.rotation = rotation;
    const onFrame = (name: string): RigBone => {
      const bone: RigBone = { name, parent: names.frame };
      if (link.length !== undefined) bone.length = link.length;
      bone.rotation = rest;
      return bone;
    };
    generated.set(names.frame, frame);
    generated.set(names.rel, onFrame(names.rel));
    generated.set(names.drawn[0], onFrame(names.drawn[0]));
    for (let k = 1; k < links.length; k++) {
      const source = authored.get(links[k]) as RigBone;
      const twin: RigBone = { name: names.drawn[k], parent: source.parent };
      for (const field of TWIN_FIELDS) {
        if (source[field] !== undefined) Object.assign(twin, { [field]: source[field] });
      }
      generated.set(names.drawn[k], twin);
    }
    generated.set(names.point, { name: names.point, parent: stop.against, x: stop.at[0], y: stop.at[1] });

    const firstWriter = lastWriter(stop, 0);
    const aimAt: RigIkConstraint = { name: names.aim, type: 'ik', bones: [names.frame], target: plant.aimAtAgainst ? stop.against : names.point, mix: 1 };
    queue(before, firstWriter, aimAt);
    queue(after, firstWriter, { name: names.copy, type: 'transform', source: links[0], bones: [names.rel], properties: { rotate: { to: { rotate: {} } } }, mixRotate: 1 });
    queue(after, firstWriter, clampOf(names.clamp[0], names.rel, names.drawn[0], lo, hi));
    for (let k = 1; k < links.length; k++) {
      const source = authored.get(links[k]) as RigBone;
      const [l, h] = stopBounds(stop, source.rotation ?? 0, sign, stop.lower as StopRange, 'lower.', `"${names.drawn[k]}"`);
      queue(after, lastWriter(stop, k), clampOf(names.clamp[k], links[k], names.drawn[k], l, h));
    }
  }

  // Splice the generated network into the original bone and constraint order.
  const bones: RigBone[] = [];
  const firstOf = new Map<string, ReadStop>();
  const lowerOf = new Map<string, { stop: ReadStop; k: number }>();
  for (const stop of stops) {
    firstOf.set(stop.links[0], stop);
    for (let k = 1; k < stop.links.length; k++) lowerOf.set(stop.links[k], { stop, k });
  }
  const take = (name: string): RigBone => generated.get(name) as RigBone;
  for (const bone of spec.bones) {
    const first = isObj(bone) ? firstOf.get(bone.name) : undefined;
    if (first !== undefined) bones.push(take(first.names.frame));
    bones.push(bone);
    if (first !== undefined) bones.push(take(first.names.rel), take(first.names.drawn[0]));
    const lower = isObj(bone) ? lowerOf.get(bone.name) : undefined;
    if (lower !== undefined) bones.push(take(lower.stop.names.drawn[lower.k]));
  }
  for (const stop of stops) bones.push(take(stop.names.point));
  const out: RigConstraint[] = [];
  constraints.forEach((c, i) => {
    out.push(...(before.get(i) ?? []), c, ...(after.get(i) ?? []));
  });
  out.push(...appended);
  return { ...spec, bones, constraints: out };
}

import { activeBones, readModel } from '../../src/core/index.ts';
import { ADMITTED_CONSTRAINT_KINDS, TRANSFORM_PROPERTIES, type CoreConstraintRecord } from '../../src/core/constraints.ts';
import { slotBonePlan, type CorePathRecord } from '../../src/core/constraints_path.ts';
import { EVERY_GLOBAL_PHYSICS, PHYSICS_DEFAULTS, type CorePhysicsRecord } from '../../src/core/constraints_physics.ts';
import {
  STEPPED_CENSUS_FIELDS,
  type SteppedCensusField,
  type SteppedCensusRow,
  CONSTRAINT_CENSUS_FIELDS,
  type ConstraintCensusField,
  type ConstraintCensusRow,
  PATH_CENSUS_FIELDS,
  type PathCensusRow,
} from './schema.ts';

/**
 * The constraints' census of one model document (issue #938) — the fields of
 * `CONSTRAINT_CENSUS_FIELDS`. The physics fields count the constraints and
 * their timelines (posed under `Physics.none`, where they apply nothing); the
 * slider fields its forms — a dial read locally or in world space, or no dial —
 * its flags, what its animation keys and its timelines. A path constraint is
 * counted in the paths' census (`pathCensusOf`) and enters the order effects
 * here. `later` counts the constraints of the kinds no cut poses yet
 * (`ADMITTED_CONSTRAINT_KINDS`; since the path cut, none).
 */
export function constraintCensusOf(modelText: string): ConstraintCensusRow {
  const doc = readModel(modelText);
  const out = Object.fromEntries(CONSTRAINT_CENSUS_FIELDS.map((f) => [f, 0])) as ConstraintCensusRow;
  const byName = new Map(doc.bones.map((b) => [b.name, b]));
  const parentOf = (n: string): string | undefined => byName.get(n)?.parent;
  const under = (n: string, top: string): boolean => {
    for (let at: string | undefined = n; at !== undefined; at = parentOf(at)) if (at === top) return true;
    return false;
  };
  const nonNormal = (n: string): boolean => (byName.get(n)?.inheritMode ?? 'normal').toLowerCase() !== 'normal';
  const moved: string[] = [];
  const inWorld: string[] = [];
  for (const c of doc.constraints) {
    const r = c.record;
    if (r === undefined || !ADMITTED_CONSTRAINT_KINDS.includes(c.kind)) {
      out.later++;
      continue;
    }
    if (r.kind === 'path') {
      // Counted in the paths' census (`pathCensusOf`); a path moves its bones in world space, which later constraints read.
      moved.push(...r.bones);
      inWorld.push(...r.bones);
      continue;
    }
    if (r.skin) out.skin++;
    if (r.kind === 'physics') {
      out.physics++;
      continue;
    }
    if (r.kind === 'slider') {
      out.slider++;
      if (r.bone === null) out['slider.boneless']++;
      else out[r.local ? 'slider.boneLocal' : 'slider.boneWorld']++;
      if (r.additive) out['slider.additive']++;
      if (r.mix !== 0 && r.mix !== 1) out['slider.mixPartial']++;
      if (r.loop) out['slider.loop']++;
      if (r.timelines.bones.length > 0) out['slider.keysBone']++;
      if (r.timelines.slots.length > 0) out['slider.keysSlot']++;
      moved.push(...r.timelines.bones.map((b) => b.name));
      continue;
    }
    const read = r.kind === 'ik' ? r.target : r.source;
    if (moved.some((m) => under(read, m))) out['order.readsMoved']++;
    if (inWorld.some((w) => r.bones.some((b) => under(w, b) && w !== b))) out['order.worldEditReposed']++;
    moved.push(...r.bones);
    if (r.kind === 'ik') {
      out.ik++;
      out[r.bones.length === 1 ? 'ik.oneBone' : 'ik.twoBone']++;
      if (r.mix === 0) out['ik.mixZero']++;
      else if (r.mix !== 1) out['ik.mixPartial']++;
      if (r.softness !== 0) out['ik.softness']++;
      if (!r.bendPositive) out['ik.bendNegative']++;
      if (r.compress) out['ik.compress']++;
      if (r.stretch) out['ik.stretch']++;
      if (r.scaleY === 'uniform') out['ik.scaleYUniform']++;
      if (r.scaleY === 'volume') out['ik.scaleYVolume']++;
      if (r.bones.some(nonNormal)) out['ik.nonNormal']++;
      if (r.bones.length === 2) {
        const p = byName.get(r.bones[0]);
        if (p !== undefined && Math.abs(Math.abs(p.scaleX ?? 1) - Math.abs(p.scaleY ?? 1)) > 0.00001) out['ik.nonUniformParent']++;
        if ((byName.get(r.bones[1])?.y ?? 0) !== 0) out['ik.childOffsetY']++;
      }
      continue;
    }
    out.transform++;
    const driven = new Set(r.properties.flatMap((f) => f.to.map((t) => t.property)));
    for (const p of driven) out[`transform.${p}` as ConstraintCensusField]++;
    if (r.properties.some((f) => f.to.some((t) => t.property !== f.property))) out['transform.crossMapping']++;
    if (r.localSource) out['transform.localSource']++;
    if (r.localTarget) out['transform.localTarget']++;
    if (r.additive) out['transform.additive']++;
    if (r.clamp) out['transform.clamp']++;
    if (r.properties.some((f) => f.offset !== 0)) out['transform.fromOffset']++;
    if (r.properties.some((f) => f.to.some((t) => t.offset !== 0))) out['transform.toOffset']++;
    if (r.properties.some((f) => f.to.some((t) => t.scale !== 1))) out['transform.toScale']++;
    if (TRANSFORM_PROPERTIES.some((p) => r.offsets[p] !== 0)) out['transform.offsets']++;
    if ([...driven].some((p) => r.mixes[p] < 0)) out['transform.mixNegative']++;
    if ([...driven].some((p) => r.mixes[p] !== 0 && r.mixes[p] !== 1)) out['transform.mixPartial']++;
    if (r.bones.some(nonNormal)) out['transform.nonNormal']++;
    if (!r.localTarget) inWorld.push(...r.bones);
  }
  for (const a of doc.animations) {
    for (const tl of a.constraints.ik) {
      out['ik.timeline']++;
      if (tl.keys.some((k, i) => i < tl.keys.length - 1 && Array.isArray(k.curve))) out['ik.timelineBezier']++;
      if (tl.keys.some((k) => JSON.stringify(k.flags) !== JSON.stringify(tl.keys[0].flags))) out['ik.timelineFlags']++;
      if (tl.keys.some((k) => k.values[0] !== 0 && k.values[0] !== 1)) out['ik.timelineMixPartial']++;
      if (tl.keys.some((k) => k.values[1] !== 0)) out['ik.timelineSoftness']++;
    }
    for (const tl of a.constraints.transform) {
      out['transform.timeline']++;
      if (tl.keys.some((k, i) => i < tl.keys.length - 1 && Array.isArray(k.curve))) out['transform.timelineBezier']++;
    }
    out['physics.timeline'] += a.constraints.physics;
    for (const tl of a.constraints.slider) out['slider.timeline'] += (tl.time === null ? 0 : 1) + (tl.mix === null ? 0 : 1);
  }
  return out;
}

/**
 * The stepped phase's census of one model document (issue #956) — the
 * fields of `STEPPED_CENSUS_FIELDS`, read off the physics records and the
 * physics timelines.
 */
export function steppedCensusOf(modelText: string): SteppedCensusRow {
  const doc = readModel(modelText);
  const out = Object.fromEntries(STEPPED_CENSUS_FIELDS.map((f) => [f, 0])) as SteppedCensusRow;
  const records = doc.constraints.flatMap((c) => (c.record?.kind === 'physics' ? [c.record as CorePhysicsRecord] : []));
  const parentOf = new Map(doc.bones.map((b) => [b.name, b.parent]));
  const bones = new Set(records.map((r) => r.bone));
  const counted = new Set<string>();
  for (const r of records) {
    for (const f of ['x', 'y', 'rotate', 'scaleX', 'shearX'] as const) if (r[f] > 0) out[f]++;
    if ((['x', 'y', 'rotate', 'scaleX', 'shearX'] as const).some((f) => r[f] < 0)) out.componentNegative++;
    for (const f of ['inertia', 'strength', 'damping', 'wind', 'gravity', 'mix', 'limit'] as const) if (r[f] !== PHYSICS_DEFAULTS[f]) out[f]++;
    if (r.massInverse !== 1 / PHYSICS_DEFAULTS.mass) out.mass++;
    if (r.step !== 1 / PHYSICS_DEFAULTS.fps) out.fps++;
    if (r.mix === 0) out.mixZero++;
    if (records.filter((q) => q.bone === r.bone).length > 1) out.sameBone++;
    for (let at = parentOf.get(r.bone); at !== undefined; at = parentOf.get(at)) {
      if (bones.has(at)) {
        out.chain++;
        break;
      }
    }
    if (r.skin) out.skin++;
  }
  for (const a of doc.animations) {
    for (const tl of a.constraints.physicsKeyed ?? []) {
      out[`timeline.${tl.kind}` as SteppedCensusField]++;
      if (tl.name === EVERY_GLOBAL_PHYSICS) out['timeline.global']++;
      const key = `${a.name}/${tl.name}`;
      if (tl.kind === 'mix' && tl.keys.some((k) => k.values[0] === 0) && !counted.has(key)) {
        counted.add(key);
        out.mixZero++;
      }
    }
  }
  return out;
}

/**
 * The path constraints' census of one model document (issue #938, second
 * cut) — the fields of `PATH_CENSUS_FIELDS`. The slot bone's reading is the
 * core's own plan (`slotBonePlan`), under every skin at once.
 */
export function pathCensusOf(modelText: string): PathCensusRow {
  const doc = readModel(modelText);
  const out = Object.fromEntries(PATH_CENSUS_FIELDS.map((f) => [f, 0])) as PathCensusRow;
  const records = doc.constraints.flatMap((c) => (c.record === undefined ? [] : [c.record]));
  const active = activeBones(doc);
  const skipped = new Set(records.flatMap((r, i) => (r.skin && !r.listedBySkin ? [i] : [])));
  const plan = slotBonePlan(doc.bones, active, records, skipped);
  const byName = new Map(doc.bones.map((b) => [b.name, b]));
  const under = (n: string, top: string): boolean => {
    for (let at: string | undefined = n; at !== undefined; at = byName.get(at)?.parent) if (at === top) return true;
    return false;
  };
  records.forEach((r, i) => {
    if (r.kind !== 'path') return;
    const c: CorePathRecord = r;
    out.path++;
    out[c.bones.length === 1 ? 'path.oneBone' : 'path.severalBones']++;
    out[c.positionMode === 'fixed' ? 'path.positionFixed' : 'path.positionPercent']++;
    out[({ length: 'path.spacingLength', fixed: 'path.spacingFixed', percent: 'path.spacingPercent', proportional: 'path.spacingProportional' } as const)[c.spacingMode]]++;
    if (c.spacing < 0) out['path.spacingNegative']++;
    out[({ tangent: 'path.tangent', chain: 'path.chain', chainScale: 'path.chainScale' } as const)[c.rotateMode]]++;
    if (c.offsetRotation !== 0) out['path.offsetRotation']++;
    const mixes = [c.mixRotate, c.mixX, c.mixY];
    if (mixes.some((m) => m !== 0 && m !== 1)) out['path.mixPartial']++;
    if (mixes.some((m) => m === 0)) out['path.mixZero']++;
    const g = c.path;
    if (g === null) out['path.noPathShown']++;
    else {
      out[g.closed ? 'path.closed' : 'path.open']++;
      out[g.constantSpeed ? 'path.constantSpeed' : 'path.statedLengths']++;
      if (g.vertices.weighted) out['path.weighted']++;
      const keyed = doc.animations.flatMap((a) => a.constraints.path.filter((t) => t.name === c.name).flatMap((t) => (t.position ?? []).map((k) => k.values[0])));
      if (!g.closed && c.positionMode === 'percent' && [c.position, ...keyed].some((v) => v < 0 || v > 1)) out['path.beyondEnds']++;
    }
    const e = plan.get(i) ?? null;
    if (c.offsetRotation !== 0 && e === null) out['path.slotBonePrevious']++;
    else if (c.offsetRotation !== 0 && e !== null && e.at !== i) out['path.slotBoneEarlier']++;
    const reads = [...c.slotDeps, c.slotBone];
    // What an earlier constraint moves: a physics constraint nothing under Physics.none, a slider the bones its animation keys.
    const movedBy = (q: CoreConstraintRecord): readonly string[] => (q.kind === 'physics' ? [] : q.kind === 'slider' ? q.timelines.bones.map((b) => b.name) : q.bones);
    if (records.slice(0, i).some((q, j) => !skipped.has(j) && movedBy(q).some((b) => reads.some((x) => under(x, b))))) out['path.afterConstraint']++;
  });
  for (const a of doc.animations) {
    for (const t of a.constraints.path) {
      if (t.position !== undefined) out['path.timelinePosition']++;
      if (t.spacing !== undefined) out['path.timelineSpacing']++;
      if (t.mix !== undefined) out['path.timelineMix']++;
      if ([t.position, t.spacing, t.mix].some((keys) => keys?.some((k, i) => i < keys.length - 1 && Array.isArray(k.curve)))) out['path.timelineBezier']++;
    }
  }
  return out;
}

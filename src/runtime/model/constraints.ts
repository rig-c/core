import { constraintRecords, type CompiledDocument } from '../../core/index.ts';
import { constraintInactiveWhy, TRANSFORM_PROPERTIES, type CoreIkRecord, type CoreTransformRecord } from '../../core/constraints.ts';
import { slotBonePlan, type CorePathRecord, type SlotBoneEvent } from '../../core/constraints_path.ts';
import {
  ikFlags, MODE_NO_SCALE, MODE_NO_SCALE_OR_REFLECTION,
  PATH_POSITION_FIXED, PATH_POSITION_PERCENT, PATH_ROTATE_CHAIN, PATH_ROTATE_CHAIN_SCALE, PATH_ROTATE_TANGENT,
  PATH_SPACING_FIXED, PATH_SPACING_LENGTH, PATH_SPACING_PERCENT, PATH_SPACING_PROPORTIONAL,
  SCALE_Y_NONE, SCALE_Y_UNIFORM, SCALE_Y_VOLUME,
} from './layout.ts';
import { RuntimeInputError, type Refusals } from './refusals.ts';
import type { RuntimeAnimation, RuntimeAttachment, RuntimeConstraint, RuntimeIk, RuntimePath, RuntimePlant, RuntimeSlot, RuntimeTransform } from './types.ts';

/** Resolve constraints to bone and slot indices in the document's order. */
export function compileConstraints(
  doc: CompiledDocument,
  active: ReadonlySet<string>,
  indexOf: (name: string) => number,
  slotIndexOf: (name: string) => number,
  parents: Int32Array,
  modes: Uint8Array,
  plant: RuntimePlant,
  refusals: Refusals,
): RuntimeConstraint[] {
  const constraints: RuntimeConstraint[] = [];
  const records = constraintRecords(doc);
  const skipped = new Set<number>();
  records.forEach((r, i) => {
    if (constraintInactiveWhy(r, active) !== null) skipped.add(i);
  });
  const pathPlan = records.some((r) => r.kind === 'path') ? slotBonePlan(doc.bones, active, records, skipped) : new Map<number, SlotBoneEvent | null>();
  for (const r of records) {
    const applied = constraintInactiveWhy(r, active) === null;
    const bones = Int32Array.from((r.kind === 'physics' ? [r.bone] : r.kind === 'slider' ? r.timelines.bones.filter(t => t.timelines.length > 0).map(t => t.name) : r.bones).map(indexOf));
    const index = constraints.length;
    if (r.kind === 'physics') {
      // The reader preserves these reciprocals for A23. The runtime integrator needs a usable setup before it can step.
      if (!Number.isFinite(r.step) || r.step <= 0) {
        throw new RuntimeInputError(`physics constraint "${r.name}": step is ${r.step}, expected a finite number greater than 0 (step = 1 / fps)`);
      }
      if (!Number.isFinite(r.massInverse)) {
        throw new RuntimeInputError(`physics constraint "${r.name}": massInverse is ${r.massInverse}, expected a finite number (massInverse = 1 / mass)`);
      }
      constraints.push({ kind: 'physics', name: r.name, index, applied, bones, setup: r });
      continue;
    }
    if (r.kind === 'slider') {
      constraints.push({ kind: 'slider', name: r.name, index, applied, bones, setup: r, bone: r.bone === null ? -1 : indexOf(r.bone), property: TRANSFORM_PROPERTIES.indexOf(r.property), animation: null as unknown as RuntimeAnimation });
      continue;
    }
    if (applied && r.bones.some((b) => !active.has(b))) refusals.note('inactive-constrained-bone', `${r.kind} constraint "${r.name}" names bone(s) ${r.bones.filter((b) => !active.has(b)).map((b) => `"${b}"`).join(', ')}, which the view leaves inactive — what the oracle writes there depends on the pass before`);
    if (r.kind === 'ik') constraints.push(compileIk(r, index, applied, bones, indexOf));
    else if (r.kind === 'path') {
      constraints.push(compilePath(r, index, applied, bones, indexOf, slotIndexOf, pathPlan.get(index) ?? null));
    } else {
      const noScaleWorld = !r.localTarget && bones.some(b => parents[b] >= 0 && (modes[b] === MODE_NO_SCALE || modes[b] === MODE_NO_SCALE_OR_REFLECTION));
      const t = compileTransform(r, index, applied && !(plant.omitLocalTransform && (r.localSource || r.localTarget)) && !(plant.omitNoScaleWorldTransform && noScaleWorld) && !(plant.omitAdditiveTransform && r.additive), bones, indexOf);
      constraints.push(t);
    }
  }
  return constraints;
}

/** Bind each path to its setup attachment and size the shared path buffers. */
export function resolvePathSetup(
  constraints: readonly RuntimeConstraint[],
  slots: readonly RuntimeSlot[],
  attachments: readonly RuntimeAttachment[],
) {
  let hasPath = false;
  let maxPathSpaces = 0;
  let maxPathVertices = 0;
  for (const c of constraints) {
    if (c.kind !== 'path') continue;
    hasPath = true;
    c.attachment = c.setup.path === null ? -1 : slots[c.slot].setupAttachment;
    const spaceCount = c.rotateMode === PATH_ROTATE_TANGENT ? c.bones.length : c.bones.length + 1;
    if (spaceCount > maxPathSpaces) maxPathSpaces = spaceCount;
    if (c.attachment >= 0) {
      const at = attachments[c.attachment];
      c.pathVertices = at.bindingCounts.length > 0 ? at.bindingCounts.length * 2 : at.local.length;
      if (c.pathVertices > maxPathVertices) maxPathVertices = c.pathVertices;
    }
  }
  return { hasPath, maxPathSpaces, maxPathVertices };
}

function compileIk(r: CoreIkRecord, index: number, applied: boolean, bones: Int32Array, indexOf: (name: string) => number): RuntimeIk {
  return {
    kind: 'ik', name: r.name, index, applied, bones, target: indexOf(r.target),
    scaleY: r.scaleY === 'uniform' ? SCALE_Y_UNIFORM : r.scaleY === 'volume' ? SCALE_Y_VOLUME : SCALE_Y_NONE,
    mix: r.mix, softness: r.softness, flags: ikFlags(r.bendPositive, r.compress, r.stretch),
  };
}

function compilePath(
  r: CorePathRecord,
  index: number,
  applied: boolean,
  bones: Int32Array,
  indexOf: (name: string) => number,
  slotIndexOf: (name: string) => number,
  ev: SlotBoneEvent | null,
): RuntimePath {
  return {
    kind: 'path',
    name: r.name,
    index,
    applied,
    bones,
    slot: slotIndexOf(r.slot),
    slotBone: indexOf(r.slotBone),
    attachment: -1,
    pathVertices: 0,
    closed: r.path?.closed ?? false,
    constantSpeed: r.path?.constantSpeed ?? true,
    lengths: Float64Array.from(r.path?.lengths ?? []),
    positionMode: r.positionMode === 'fixed' ? PATH_POSITION_FIXED : PATH_POSITION_PERCENT,
    spacingMode: r.spacingMode === 'fixed' ? PATH_SPACING_FIXED : r.spacingMode === 'percent' ? PATH_SPACING_PERCENT : r.spacingMode === 'proportional' ? PATH_SPACING_PROPORTIONAL : PATH_SPACING_LENGTH,
    rotateMode: r.rotateMode === 'chain' ? PATH_ROTATE_CHAIN : r.rotateMode === 'chainScale' ? PATH_ROTATE_CHAIN_SCALE : PATH_ROTATE_TANGENT,
    offsetRotation: r.offsetRotation,
    position: r.position,
    spacing: r.spacing,
    mixRotate: r.mixRotate,
    mixX: r.mixX,
    mixY: r.mixY,
    slotEventAt: ev === null ? -1 : ev.at,
    slotEventAfter: ev?.when === 'after',
    setup: r,
  };
}

function compileTransform(r: CoreTransformRecord, index: number, applied: boolean, bones: Int32Array, indexOf: (name: string) => number): RuntimeTransform {
  const fromProperty: number[] = [];
  const fromOffset: number[] = [];
  const toStart: number[] = [];
  const toEnd: number[] = [];
  const toProperty: number[] = [];
  const toOffset: number[] = [];
  const toScale: number[] = [];
  const toMax: number[] = [];
  for (const from of r.properties) {
    fromProperty.push(TRANSFORM_PROPERTIES.indexOf(from.property));
    fromOffset.push(from.offset);
    toStart.push(toProperty.length);
    for (const to of from.to) {
      toProperty.push(TRANSFORM_PROPERTIES.indexOf(to.property));
      toOffset.push(to.offset);
      toScale.push(to.scale);
      toMax.push(to.max);
    }
    toEnd.push(toProperty.length);
  }
  return {
    kind: 'transform', name: r.name, index, applied, bones, source: indexOf(r.source),
    fromProperty: Int32Array.from(fromProperty), fromOffset: Float64Array.from(fromOffset), toStart: Int32Array.from(toStart), toEnd: Int32Array.from(toEnd),
    toProperty: Int32Array.from(toProperty), toOffset: Float64Array.from(toOffset), toScale: Float64Array.from(toScale), toMax: Float64Array.from(toMax),
    offsets: Float64Array.from(TRANSFORM_PROPERTIES.map((p) => r.offsets[p])),
    mixes: Float64Array.from(TRANSFORM_PROPERTIES.map((p) => r.mixes[p])),
    clamp: r.clamp, localSource: r.localSource, localTarget: r.localTarget, additive: r.additive,
  };
}

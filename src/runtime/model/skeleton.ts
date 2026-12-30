import { activeBones, foldInheritMode, type CompiledDocument } from '../../core/index.ts';
import {
  LOCALS, L_ROTATION, L_SCALE_X, L_SCALE_Y, L_SHEAR_X, L_SHEAR_Y, L_X, L_Y,
  MODE_NORMAL, MODE_ONLY_TRANSLATION, MODE_NO_ROTATION_OR_REFLECTION, MODE_NO_SCALE, MODE_NO_SCALE_OR_REFLECTION,
} from './layout.ts';
import { RuntimeInputError } from './refusals.ts';
import type { RuntimePlant } from './types.ts';

const MODE_CODES = { normal: MODE_NORMAL, onlyTranslation: MODE_ONLY_TRANSLATION, noRotationOrReflection: MODE_NO_ROTATION_OR_REFLECTION, noScale: MODE_NO_SCALE, noScaleOrReflection: MODE_NO_SCALE_OR_REFLECTION } as const;

/** Name lookups, setup locals and subtree order for the document's skeleton. */
export function compileSkeleton(doc: CompiledDocument, plant: RuntimePlant) {
  const nb = doc.bones.length;
  const boneIndex = new Map(doc.bones.map((b, i) => [b.name, i]));
  const indexOf = (name: string): number => {
    const i = boneIndex.get(name);
    if (i === undefined) throw new RuntimeInputError(`bone "${name}" is not a bone of this document (readModel refuses it first)`);
    return i;
  };
  const slotIndex = new Map(doc.slots.map((s, i) => [s.name, i]));
  const slotIndexOf = (name: string): number => {
    const i = slotIndex.get(name);
    if (i === undefined) throw new RuntimeInputError(`slot "${name}" is not a slot of this document (readModel refuses it first)`);
    return i;
  };
  const active = activeBones(doc);
  const parents = new Int32Array(nb);
  const modes = new Uint8Array(nb);
  const activeFlags = new Uint8Array(nb);
  const lengths = new Float64Array(nb);
  const setup = new Float64Array(nb * LOCALS);
  doc.bones.forEach((b, i) => {
    parents[i] = b.parent === undefined ? -1 : indexOf(b.parent);
    if (parents[i] >= i) throw new RuntimeInputError(`bone "${b.name}" is listed before its parent (readModel refuses it first)`);
    const mode = b.inheritMode === undefined ? 'normal' : foldInheritMode(b.inheritMode);
    if (mode === null) throw new RuntimeInputError(`bone "${b.name}": inheritMode ${JSON.stringify(b.inheritMode)} is no mode (readModel refuses it first)`);
    modes[i] = MODE_CODES[mode];
    activeFlags[i] = active.has(b.name) ? 1 : 0;
    lengths[i] = b.length ?? 0;
    const o = i * LOCALS;
    setup[o + L_X] = b.x ?? 0;
    setup[o + L_Y] = b.y ?? 0;
    setup[o + L_ROTATION] = b.rotation ?? 0;
    setup[o + L_SCALE_X] = b.scaleX ?? 1;
    setup[o + L_SCALE_Y] = b.scaleY ?? 1;
    setup[o + L_SHEAR_X] = b.shearX ?? 0;
    setup[o + L_SHEAR_Y] = b.shearY ?? 0;
  });
  if (plant.setupNudge !== undefined) setup[indexOf(plant.setupNudge.bone) * LOCALS + plant.setupNudge.field] += plant.setupNudge.delta;
  // Each bone's subtree, in bone order: bones are listed parents first, so each index is appended to its own list and its ancestors' in ascending order.
  const lists: number[][] = doc.bones.map(() => []);
  for (let k = 0; k < nb; k++) for (let at = k; at >= 0; at = parents[at]) lists[at].push(k);
  const subtreeStart = new Int32Array(nb + 1);
  const flat: number[] = [];
  for (let k = 0; k < nb; k++) {
    subtreeStart[k] = flat.length;
    for (const x of lists[k]) flat.push(x);
  }
  subtreeStart[nb] = flat.length;
  return { nb, boneIndex, indexOf, slotIndex, slotIndexOf, active, parents, modes, activeFlags, lengths, setup, subtreeStart, flat };
}

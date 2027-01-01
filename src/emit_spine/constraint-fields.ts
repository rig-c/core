import { CompileError } from '../errors.ts';
import { PHYSICS_PARAMS } from '../keyorder.ts';
import type { ModelConstraint, ModelConstraintKind } from '../model.ts';

/** The five components a physics constraint drives; each reads 0 in its absence. */
const PHYSICS_COMPONENT_FIELDS = ['x', 'y', 'rotate', 'scaleX', 'shearX'] as const;

/**
 * Each constraint's fields after `name, type`, in the order its builder
 * inserted them before the model existed — read off `buildRigConstraint`'s
 * branch per kind (its `copy` lists and assignments, in call order) and, for a
 * physics constraint the motion spec's table declares, off that loop:
 *
 * - `ik`: `bones, target, scaleY, mix, softness, bendPositive, compress, stretch, skin`
 * - `transform`: `bones, source, properties, localSource, localTarget, additive, clamp,
 *   rotation, x, y, scaleX, scaleY, shearY, mixRotate, mixX, mixY, mixScaleX, mixScaleY,
 *   mixShearY, skin`
 * - `path`: `bones, slot, positionMode, spacingMode, rotateMode, rotation, position, spacing,
 *   mixRotate, mixX, mixY, skin`
 * - `slider`: `animation, additive, loop, mix, bone, property, from, to, scale, max, local,
 *   time, skin` — `bone` … `local` and `time` are exclusive (the bone-less form), so one
 *   list holds both branches
 * - `physics` (rig): `bone, scaleY, x, y, rotate, scaleX, shearX, limit, fps, inertia,
 *   strength, damping, mass, wind, gravity, mix, inertiaGlobal, strengthGlobal,
 *   dampingGlobal, massGlobal, windGlobal, gravityGlobal, mixGlobal, skin`
 * - `physics` (motion table): `bone, x, y, rotate, scaleX, shearX`, then `PHYSICS_PARAMS`'
 *   order — `inertia` … `mix, fps, limit`
 *
 * The rows of the key-order table list `type, name` and a few fields of ik,
 * transform and physics; path and slider have no row, so there every position
 * here is a byte.
 */
const CONSTRAINT_FIELD_ORDER: Readonly<Record<ModelConstraintKind | 'physics table', readonly string[]>> = {
  ik: ['bones', 'target', 'scaleY', 'mix', 'softness', 'bendPositive', 'compress', 'stretch', 'skin'],
  transform: [
    'bones', 'source', 'properties', 'localSource', 'localTarget', 'additive', 'clamp', 'rotation', 'x', 'y', 'scaleX',
    'scaleY', 'shearY', 'mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY', 'skin',
  ],
  path: [
    'bones', 'slot', 'positionMode', 'spacingMode', 'rotateMode', 'rotation', 'position', 'spacing', 'mixRotate', 'mixX',
    'mixY', 'skin',
  ],
  slider: ['animation', 'additive', 'loop', 'mix', 'bone', 'property', 'from', 'to', 'scale', 'max', 'local', 'time', 'skin'],
  physics: [
    'bone', 'scaleY', 'x', 'y', 'rotate', 'scaleX', 'shearX', 'limit', 'fps', 'inertia', 'strength', 'damping', 'mass', 'wind',
    'gravity', 'mix', 'inertiaGlobal', 'strengthGlobal', 'dampingGlobal', 'massGlobal', 'windGlobal', 'gravityGlobal',
    'mixGlobal', 'skin',
  ],
  'physics table': ['bone', ...PHYSICS_COMPONENT_FIELDS, ...PHYSICS_PARAMS.map(([param]) => param)],
};

/** Fill the constraint's ordered fields after its name and kind. */
export function emitConstraintFields(model: ModelConstraint, out: Record<string, unknown>): void {
  const order = CONSTRAINT_FIELD_ORDER[model.kind === 'physics' && model.declaredIn === 'motion' ? 'physics table' : model.kind];
  const stray = Object.keys(model).filter((key) => key !== 'kind' && key !== 'name' && key !== 'declaredIn' && !order.includes(key));
  if (stray.length > 0) {
    throw new CompileError(`internal: ${model.kind} constraint "${model.name}" carries ${stray.join(', ')}, which the emitter has no place for`, 'CE_EMIT_INTERNAL_CONSTRAINT_FIELDS');
  }
  for (const field of order) {
    if (!Object.hasOwn(model, field)) continue;
    const value = model[field];
    if (value === undefined) continue;
    if (model.kind === 'physics') {
      if ((PHYSICS_COMPONENT_FIELDS as readonly string[]).includes(field) && value === 0) continue;
      if (PHYSICS_PARAMS.some(([param, dflt]) => param === field && value === dflt)) continue;
    }
    out[field] = value;
  }
}

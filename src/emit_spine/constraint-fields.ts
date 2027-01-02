import { CompileError } from '../errors.ts';
import { PHYSICS_PARAMS } from '../keyorder.ts';
import type { ModelConstraint, ModelConstraintKind } from '../model.ts';

/** The five components a physics constraint drives; each reads 0 in its absence. */
const PHYSICS_COMPONENT_FIELDS = ['x', 'y', 'rotate', 'scaleX', 'shearX'] as const;
const PHYSICS_COMPONENT_SET: ReadonlySet<string> = new Set(PHYSICS_COMPONENT_FIELDS);
const PHYSICS_PARAM_DEFAULTS: ReadonlyMap<string, unknown> = new Map(PHYSICS_PARAMS);

/**
 * Each constraint's fields after `name, type`, in the order its builder
 * inserted them before the model existed.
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

const ORDER_SETS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(CONSTRAINT_FIELD_ORDER).map(([kind, fields]) => [kind, new Set(fields)]),
);

/** Fill the constraint's ordered fields after its name and kind. */
export function emitConstraintFields(model: ModelConstraint, out: Record<string, unknown>): void {
  const orderKey = model.kind === 'physics' && model.declaredIn === 'motion' ? 'physics table' : model.kind;
  if (!Object.hasOwn(CONSTRAINT_FIELD_ORDER, orderKey)) {
    const stray = [`kind=${String(model.kind)}`];
    throw new CompileError(`internal: ${model.kind} constraint "${model.name}" carries ${stray.join(', ')}, which the emitter has no place for`, 'CE_EMIT_INTERNAL_CONSTRAINT_FIELDS');
  }
  const order = CONSTRAINT_FIELD_ORDER[orderKey];
  const allowed = ORDER_SETS.get(orderKey)!;
  let stray: string[] | null = null;
  for (const key of Object.keys(model)) {
    if (key === 'kind' || key === 'name' || key === 'declaredIn' || allowed.has(key)) continue;
    if (stray === null) stray = [];
    stray.push(key);
  }
  if (stray !== null) {
    throw new CompileError(`internal: ${model.kind} constraint "${model.name}" carries ${stray.join(', ')}, which the emitter has no place for`, 'CE_EMIT_INTERNAL_CONSTRAINT_FIELDS');
  }
  const isPhysics = model.kind === 'physics';
  for (const field of order) {
    if (!Object.hasOwn(model, field)) continue;
    const value = model[field];
    if (value === undefined) continue;
    if (isPhysics) {
      if (PHYSICS_COMPONENT_SET.has(field) && value === 0) continue;
      if (PHYSICS_PARAM_DEFAULTS.has(field) && value === PHYSICS_PARAM_DEFAULTS.get(field)) continue;
    }
    out[field] = value;
  }
}

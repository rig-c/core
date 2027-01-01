import type { SpecEnumTable, SpecValueType } from '../keys.ts';
import type { RigMeshAttachment } from './attachment-types.ts';
import type { RigBoneFrom } from './setup-types.ts';
import { RIG_SKIN_KEYS } from './skin.ts';

/**
 * Every key each shape of this format owns, keyed by the interface that
 * declares it — the runtime shadow of the types, which TypeScript erases.
 *
 * 🔒 **Hand-written and mechanically held to the interfaces.** `CUR17` in
 * `selftest.ts` reads the rig declaration modules, extracts each named interface's
 * field list and compares it to the entry here, so the pair cannot drift: adding
 * a field and forgetting this table is a red run, not a key an author cannot
 * write. `CUR18` closes the other direction — a key declared here and occurring
 * nowhere else in the tree is refused, which is exactly what `scaleYMode` was.
 *
 * ⚠️ `RigUnimplementedAttachment` is deliberately absent. It carries
 * `[field: string]: unknown` because its whole job is to let a spec *say* a
 * `point` or a `linkedmesh` and get a named `NotImplementedError` back; checking
 * the keys of an attachment rigc is about to refuse by type would name the wrong
 * fault.
 */
export const RIG_KEYS = {
  RigSpec: ['spec', 'name', 'note', 'skeleton', 'images', 'bones', 'slots', 'skins', 'constraints', 'events', 'invariants', 'stops'],
  RigStop: ['chain', 'links', 'against', 'at', 'inward', 'outward', 'lower'],
  RigStopLower: ['inward', 'outward'],
  RigSkeletonHeader: ['x', 'y', 'width', 'height', 'fps', 'referenceScale', 'images', 'audio', 'stageBox'],
  RigStageBox: ['slot', 'attachment'],
  RigBone: ['name', 'parent', 'length', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY', 'inherit', 'skin', 'color', 'icon', 'from'],
  RigBoneFrom: ['anchor', 'slotWindow', 'meshCenter', 'rotation'],
  RigSlot: ['name', 'bone', 'attachment', 'color', 'dark', 'blend'],
  RigEvent: ['int', 'float', 'string', 'audio', 'volume', 'balance'],
  RigInvariants: ['meshSlots', 'meshTriangles', 'axisBone', 'massBone', 'detached', 'deformMayFold', 'deformSliderCombinations', 'consumerDrivenMix', 'idleDrivesMeshes', 'axes'],
  RigAxis: ['name', 'through', 'bones', 'tolerance'],
  RigIdleDrivesMeshes: ['why'],
  RigDetachedRule: ['bone', 'notUnder', 'why'],
  RigDeformFoldExemption: ['slot', 'why'],
  RigConsumerDrivenMix: ['constraint', 'type', 'why'],
  // Not retyped: `RIG_SKIN_KEYS` already IS this set, and it is the set
  // `splitRigSkin` refuses a long-form skin's stray key against. A second
  // spelling of it here would be two lists that have to agree, which is the
  // defect this whole table is checked to avoid.
  RigSkinEntry: RIG_SKIN_KEYS,
  RigIkConstraint: ['name', 'skin', 'type', 'bones', 'target', 'scaleY', 'mix', 'softness', 'bendPositive', 'compress', 'stretch'],
  RigTransformConstraint: [
    'name', 'skin', 'type', 'bones', 'source', 'localSource', 'localTarget', 'additive', 'clamp', 'properties',
    'rotation', 'x', 'y', 'scaleX', 'scaleY', 'shearY',
    'mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY',
  ],
  RigPathConstraint: [
    'name', 'skin', 'type', 'bones', 'slot', 'positionMode', 'spacingMode', 'rotateMode',
    'rotation', 'position', 'spacing', 'mixRotate', 'mixX', 'mixY',
  ],
  RigPhysicsConstraint: [
    'name', 'skin', 'type', 'bone', 'x', 'y', 'rotate', 'scaleX', 'shearX', 'scaleY', 'limit', 'fps',
    'inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix',
    'inertiaGlobal', 'strengthGlobal', 'dampingGlobal', 'massGlobal', 'windGlobal', 'gravityGlobal', 'mixGlobal',
  ],
  RigSliderConstraint: [
    'name', 'skin', 'type', 'animation', 'mix', 'additive', 'loop', 'bone', 'property', 'from', 'to', 'scale',
    'max', 'local', 'time',
  ],
  RigTransformProperty: ['offset', 'to'],
  RigTransformTo: ['offset', 'max', 'scale'],
  RigRegionAttachment: ['type', 'name', 'path', 'image', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'width', 'height', 'color', 'sequence'],
  RigMeshAttachment: [
    'type', 'name', 'path', 'image', 'uvs', 'triangles', 'vertices', 'weights', 'boneIndexing', 'hull', 'edges',
    'width', 'height', 'color', 'generator', 'depth', 'sequence',
  ],
  RigLinkedMeshAttachment: [
    'type', 'name', 'path', 'image', 'source', 'slot', 'skin', 'timelines', 'width', 'height', 'color', 'sequence',
    // Declared so the refusal can name them — see `RigLinkedMeshAttachment`.
    'uvs', 'triangles', 'vertices', 'weights', 'boneIndexing', 'hull', 'edges', 'generator',
  ],
  RigMeshBinding: ['bone', 'x', 'y', 'weight'],
  RigSequence: ['count', 'start', 'digits', 'setup'],
  RigBoundingBoxAttachment: ['vertexCount', 'vertices', 'weights', 'boneIndexing', 'color', 'type', 'name'],
  RigClippingAttachment: ['vertexCount', 'vertices', 'weights', 'boneIndexing', 'color', 'type', 'name', 'end', 'convex', 'inverse', 'alphaClip'],
  RigAlphaClip: ['slot', 'skin', 'attachment', 'alpha', 'tolerance', 'maxVertices'],
  RigPathAttachment: ['vertexCount', 'vertices', 'weights', 'boneIndexing', 'color', 'type', 'name', 'closed', 'constantSpeed', 'lengths'],
  RigRingGenerator: ['kind', 'hull', 'center', 'inner', 'size', 'bias', 'controls'],
  RigRibbonGenerator: ['kind', 'size', 'rows', 'chain'],
  RigContourGenerator: ['kind', 'tolerance', 'margin', 'maxVertices', 'alpha', 'depth', 'soft'],
  RigGridGenerator: ['kind', 'us', 'vs', 'cols', 'rows', 'depth', 'soft'],
  RigSegmentsGenerator: ['kind', 'cell', 'bones', 'falloff', 'influence', 'alpha', 'anchor'],
  RigSegmentsFalloff: ['power', 'radius', 'maxBones', 'minWeight'],
  RigSegmentsInfluence: ['radius', 'across', 'max', 'shape'],
  RigSegmentSpan: ['bone', 'from', 'to'],
  RigMeshBias: ['axis_deg', 'ramp'],
  RigDepthMap: ['image', 'near', 'zScale', 'gamma', 'contrast', 'bias'],
  RigSoftRegion: ['bone', 'mask'],
} as const satisfies Record<string, readonly string[]>;

/**
 * The type every key of `RIG_KEYS` holds, shape by shape — what
 * `refuseValuesOfTheWrongType` refuses a value against (issue #890).
 *
 * 🔒 **Beside the key table, and held equal to it twice.** `satisfies` over
 * `RigTypeTable` makes a key typed here and absent there, or admitted there and
 * untyped here, a type error; the selftest compares the two at runtime as well,
 * and derives each checked type from the interface the row is named for, so a
 * field declared `number` and typed `string` here is a red run rather than a
 * refusal of correct work.
 *
 * Where an unchecked `object` or `mixed` row is refused: a nested shape by the
 * reader that walks it; `RigSegmentsGenerator.bones` (`mixed`: a name, a chain
 * of names or a span) by the segments generator, by index. Where an `enum` row
 * is refused is not a list in prose any more: `RIG_ENUMS`, below, has one entry
 * per `enum` row — a set refused by `refuseValuesOutsideTheirSet`, or the
 * reader that refuses it — and `satisfies` makes a row without one a type error.
 *
 * ⚠️ Until issue #900 this comment carried that list, and ended by naming three
 * `enum` keys with **no** owner: `boneIndexing`, `from.rotation` and a
 * generator `kind`. The list was right about the three and wrong by omission
 * about a fourth — the cut manifest's `mesh.kind`, which `MANIFEST_TYPES` said
 * "the manifest mesh reader" held and which that reader read as a ribbon in one
 * place and a ring in another. A list of owners in a comment is a claim nothing
 * checks; the table is one a control reads.
 */
type RigTypeTable = {
  readonly [S in keyof typeof RIG_KEYS]: { readonly [K in (typeof RIG_KEYS)[S][number]]: SpecValueType };
};

export const RIG_TYPES = {
  RigSpec: {
    spec: 'enum', name: 'string', note: 'string', skeleton: 'object', images: 'string', bones: 'object[]', slots: 'object[]',
    skins: 'map of object', constraints: 'object[]', events: 'map of object', invariants: 'object', stops: 'object[]',
  },
  RigStop: { chain: 'string', links: 'string[]', against: 'string', at: 'number[]', inward: 'number', outward: 'number', lower: 'object' },
  RigStopLower: { inward: 'number', outward: 'number' },
  RigSkeletonHeader: {
    x: 'number', y: 'number', width: 'number | null', height: 'number | null', fps: 'number', referenceScale: 'number',
    images: 'string', audio: 'string | null', stageBox: 'object',
  },
  RigStageBox: { slot: 'string', attachment: 'string' },
  RigBone: {
    name: 'string', parent: 'string', length: 'number', x: 'number', y: 'number', rotation: 'number', scaleX: 'number',
    scaleY: 'number', shearX: 'number', shearY: 'number', inherit: 'enum', skin: 'boolean', color: 'string', icon: 'string',
    from: 'object',
  },
  RigBoneFrom: { anchor: 'string', slotWindow: 'string', meshCenter: 'string', rotation: 'enum' },
  RigSlot: { name: 'string', bone: 'string', attachment: 'string | null', color: 'string', dark: 'string', blend: 'enum' },
  RigEvent: { int: 'number', float: 'number', string: 'string', audio: 'string', volume: 'number', balance: 'number' },
  RigInvariants: {
    meshSlots: 'number', meshTriangles: 'number', axisBone: 'string', massBone: 'string', detached: 'object[]',
    deformMayFold: 'object[]', deformSliderCombinations: 'object[]', consumerDrivenMix: 'object[]',
    idleDrivesMeshes: 'object', axes: 'object[]',
  },
  RigAxis: { name: 'string', through: 'string[]', bones: 'string[]', tolerance: 'number' },
  RigIdleDrivesMeshes: { why: 'string' },
  RigDetachedRule: { bone: 'string', notUnder: 'string', why: 'string' },
  RigDeformFoldExemption: { slot: 'string', why: 'string' },
  RigConsumerDrivenMix: { constraint: 'string', type: 'enum', why: 'string' },
  RigSkinEntry: {
    attachments: 'map of object', bones: 'string[]', ik: 'string[]', transform: 'string[]', path: 'string[]',
    physics: 'string[]', slider: 'string[]',
  },
  RigIkConstraint: {
    name: 'string', skin: 'boolean', type: 'enum', bones: 'string[]', target: 'string', scaleY: 'enum', mix: 'number',
    softness: 'number', bendPositive: 'boolean', compress: 'boolean', stretch: 'boolean',
  },
  RigTransformConstraint: {
    name: 'string', skin: 'boolean', type: 'enum', bones: 'string[]', source: 'string', localSource: 'boolean',
    localTarget: 'boolean', additive: 'boolean', clamp: 'boolean', properties: 'map of object',
    rotation: 'number', x: 'number', y: 'number', scaleX: 'number', scaleY: 'number', shearY: 'number',
    mixRotate: 'number', mixX: 'number', mixY: 'number', mixScaleX: 'number', mixScaleY: 'number', mixShearY: 'number',
  },
  RigPathConstraint: {
    name: 'string', skin: 'boolean', type: 'enum', bones: 'string[]', slot: 'string', positionMode: 'enum',
    spacingMode: 'enum', rotateMode: 'enum', rotation: 'number', position: 'number', spacing: 'number',
    mixRotate: 'number', mixX: 'number', mixY: 'number',
  },
  RigPhysicsConstraint: {
    name: 'string', skin: 'boolean', type: 'enum', bone: 'string', x: 'number', y: 'number', rotate: 'number',
    scaleX: 'number', shearX: 'number', scaleY: 'enum', limit: 'number', fps: 'number', inertia: 'number',
    strength: 'number', damping: 'number', mass: 'number', wind: 'number', gravity: 'number', mix: 'number',
    inertiaGlobal: 'boolean', strengthGlobal: 'boolean', dampingGlobal: 'boolean', massGlobal: 'boolean',
    windGlobal: 'boolean', gravityGlobal: 'boolean', mixGlobal: 'boolean',
  },
  RigSliderConstraint: {
    name: 'string', skin: 'boolean', type: 'enum', animation: 'string', mix: 'number', additive: 'boolean',
    loop: 'boolean', bone: 'string', property: 'enum', from: 'number', to: 'number', scale: 'number', max: 'number',
    local: 'boolean', time: 'number',
  },
  RigTransformProperty: { offset: 'number', to: 'map of object' },
  RigTransformTo: { offset: 'number', max: 'number', scale: 'number' },
  RigRegionAttachment: {
    type: 'enum', name: 'string', path: 'string', image: 'string', x: 'number', y: 'number', rotation: 'number',
    scaleX: 'number', scaleY: 'number', width: 'number', height: 'number', color: 'string', sequence: 'object',
  },
  RigMeshAttachment: {
    type: 'enum', name: 'string', path: 'string', image: 'string', uvs: 'number[]', triangles: 'number[]',
    vertices: 'number[]', weights: 'object[][]', boneIndexing: 'enum', hull: 'number', edges: 'number[]',
    width: 'number', height: 'number', color: 'string', generator: 'object', depth: 'object', sequence: 'object',
  },
  RigLinkedMeshAttachment: {
    type: 'enum', name: 'string', path: 'string', image: 'string', source: 'string', slot: 'string', skin: 'string',
    timelines: 'boolean', width: 'number', height: 'number', color: 'string', sequence: 'object',
    uvs: 'number[]', triangles: 'number[]', vertices: 'number[]', weights: 'object[][]', boneIndexing: 'enum',
    hull: 'number', edges: 'number[]', generator: 'object',
  },
  RigMeshBinding: { bone: 'string', x: 'number', y: 'number', weight: 'number' },
  RigSequence: { count: 'number', start: 'number', digits: 'number', setup: 'number' },
  RigBoundingBoxAttachment: {
    vertexCount: 'number', vertices: 'number[]', weights: 'object[][]', boneIndexing: 'enum', color: 'string', type: 'enum', name: 'string',
  },
  RigClippingAttachment: {
    vertexCount: 'number', vertices: 'number[]', weights: 'object[][]', boneIndexing: 'enum', color: 'string', type: 'enum', name: 'string',
    end: 'string', convex: 'boolean', inverse: 'boolean', alphaClip: 'object',
  },
  RigAlphaClip: { slot: 'string', skin: 'string', attachment: 'string', alpha: 'number', tolerance: 'number', maxVertices: 'number' },
  RigPathAttachment: {
    vertexCount: 'number', vertices: 'number[]', weights: 'object[][]', boneIndexing: 'enum', color: 'string', type: 'enum', name: 'string',
    closed: 'boolean', constantSpeed: 'boolean', lengths: 'number[]',
  },
  RigRingGenerator: {
    kind: 'enum', hull: 'number[][]', center: 'number[]', inner: 'number', size: 'number[]', bias: 'object',
    controls: 'string[]',
  },
  RigRibbonGenerator: { kind: 'enum', size: 'number[]', rows: 'number', chain: 'string[]' },
  RigContourGenerator: {
    kind: 'enum', tolerance: 'number', margin: 'number', maxVertices: 'number', alpha: 'number', depth: 'object',
    soft: 'object',
  },
  RigGridGenerator: { kind: 'enum', us: 'number[]', vs: 'number[]', cols: 'number', rows: 'number', depth: 'object', soft: 'object' },
  RigSegmentsGenerator: {
    kind: 'enum', cell: 'number', bones: 'mixed', falloff: 'object', influence: 'object', alpha: 'number', anchor: 'number[]',
  },
  RigSegmentsFalloff: { power: 'number', radius: 'number', maxBones: 'number', minWeight: 'number' },
  RigSegmentsInfluence: { radius: 'number', across: 'boolean', max: 'number', shape: 'enum' },
  RigSegmentSpan: { bone: 'string', from: 'number[]', to: 'number[]' },
  RigMeshBias: { axis_deg: 'number', ramp: 'number[]' },
  RigDepthMap: { image: 'string', near: 'enum', zScale: 'number', gamma: 'number', contrast: 'number', bias: 'number' },
  RigSoftRegion: { bone: 'string', mask: 'string' },
} as const satisfies RigTypeTable;

/** The two sources a bone's `from.rotation` names (`RigBoneFrom.rotation`). */
export const RIG_FROM_ROTATIONS = ['axis', 'anchor'] as const satisfies ReadonlyArray<NonNullable<RigBoneFrom['rotation']>>;

/** The two ways a weighted `vertices` run names its bones (`RigMeshAttachment.boneIndexing`). */
export const RIG_BONE_INDEXING = ['name', 'raw'] as const satisfies ReadonlyArray<NonNullable<RigMeshAttachment['boneIndexing']>>;

/** What `boneIndexing` outside its set was read as, measured before issue #900. */
const BONE_INDEXING_READ_AS =
  'anything else was read as the default "name" in silence: a weighted "vertices" run was refused as unflagged, ' +
  'and every other attachment built byte for byte as if the key were absent';

/**
 * Who refuses each `enum` row of `RIG_TYPES` outside its set (issue #900) —
 * `SpecEnumTable` in [`keys.ts`](../keys.ts) says what the two kinds of entry
 * mean, and `satisfies` makes an `enum` row without one a type error.
 *
 * ⭐ A `set` is stated for exactly the rows nobody held: measured when this
 * table was written, `boneIndexing` built green at `5`, `"foo"` and `"named"`
 * (the spelling the issue itself used) as the default, and `from.rotation`
 * built green at `5` and `"foo"` with the bone's setup rotation dropped. Every
 * other row already had a reader that refused a planted `5` and `"foo"` by
 * name, and keeps it; the generator's `kind` is the one of those that is a
 * dispatch, and its refusal is new — it threw a `TypeError` (*undefined is not
 * an object (evaluating 'generator.size')*), because the scan skipped a `kind`
 * it had no row for and the mesh builder fell through to the ring branch.
 */
export const RIG_ENUMS = {
  RigSpec: { spec: { owner: 'parseRigSpec' } },
  RigBone: { inherit: { owner: 'parseRigSpec' } },
  RigBoneFrom: {
    rotation: {
      set: RIG_FROM_ROTATIONS,
      readAs: 'anything else was read as no rotation source, and the bone was emitted without the setup rotation it asked for',
    },
  },
  RigSlot: { blend: { owner: 'parseRigSpec' } },
  RigConsumerDrivenMix: { type: { owner: 'checkConsumerMix' } },
  RigIkConstraint: { type: { owner: 'buildRigConstraint' }, scaleY: { owner: 'buildRigConstraint' } },
  RigTransformConstraint: { type: { owner: 'buildRigConstraint' } },
  RigPathConstraint: {
    type: { owner: 'buildRigConstraint' },
    positionMode: { owner: 'buildRigConstraint' },
    spacingMode: { owner: 'buildRigConstraint' },
    rotateMode: { owner: 'buildRigConstraint' },
  },
  RigPhysicsConstraint: { type: { owner: 'buildRigConstraint' }, scaleY: { owner: 'buildRigConstraint' } },
  RigSliderConstraint: { type: { owner: 'buildRigConstraint' }, property: { owner: 'buildRigConstraint' } },
  RigRegionAttachment: { type: { owner: 'buildRigAttachment' } },
  RigMeshAttachment: { type: { owner: 'buildRigAttachment' }, boneIndexing: { set: RIG_BONE_INDEXING, readAs: BONE_INDEXING_READ_AS } },
  RigLinkedMeshAttachment: { type: { owner: 'buildRigAttachment' }, boneIndexing: { set: RIG_BONE_INDEXING, readAs: BONE_INDEXING_READ_AS } },
  RigBoundingBoxAttachment: { type: { owner: 'buildRigAttachment' }, boneIndexing: { set: RIG_BONE_INDEXING, readAs: BONE_INDEXING_READ_AS } },
  RigClippingAttachment: { type: { owner: 'buildRigAttachment' }, boneIndexing: { set: RIG_BONE_INDEXING, readAs: BONE_INDEXING_READ_AS } },
  RigPathAttachment: { type: { owner: 'buildRigAttachment' }, boneIndexing: { set: RIG_BONE_INDEXING, readAs: BONE_INDEXING_READ_AS } },
  // The generator's `kind` chooses the row its other keys are checked against,
  // so a `kind` outside the five has no row to be visited in: the scan that
  // dispatches on it is where it is refused.
  RigRingGenerator: { kind: { owner: 'checkRigSpecKeys' } },
  RigRibbonGenerator: { kind: { owner: 'checkRigSpecKeys' } },
  RigContourGenerator: { kind: { owner: 'checkRigSpecKeys' } },
  RigGridGenerator: { kind: { owner: 'checkRigSpecKeys' } },
  RigSegmentsGenerator: { kind: { owner: 'checkRigSpecKeys' } },
  RigSegmentsInfluence: { shape: { owner: 'segmentsInfluenceOf' } },
  RigDepthMap: { near: { owner: 'sampleMeshDepth' } },
} as const satisfies SpecEnumTable<typeof RIG_TYPES>;

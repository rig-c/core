import type { ModelKey, ModelTimelines, SkinTableEntry, ModelVertices, ModelAtlasRect, ModelSkin, ModelConstraint, CompiledAnimation, CompiledModel } from './records.ts';
import { type DocValue, plain, named, ordered } from './values.ts';
import { CompileError } from '../errors.ts';
import { pagesOfAtlas } from './atlas.ts';
import { spineFileSha256 } from './digest.ts';

// ---------------------------------------------------------------------------
// the document: `rigc-compiled/3` (issue #922, cut 1f; `pages` and `/2`,
// issue #1016; `stage`, `editorOrder` and each page's `pma` and `scale`, `/3`,
// issue #1026)
// ---------------------------------------------------------------------------

/**
 * The document's `spec` value. `/2` since issue #1016 added the `pages`
 * section: a `/1` reader (`readModel` of rigc 1.6) refuses a section it does
 * not know by name, so the same spec over a new section would be refused by
 * every reader already installed rather than read wrongly — a new spec says so
 * before the first section is opened. `/3` since issue #1026 added `stage`,
 * `editorOrder` and two fields on every page, for the same reason: a `/2`
 * reader refuses each of them by name. `readModel` reads all three.
 */
export const MODEL_DOCUMENT_SPEC = 'rigc-compiled/3';

/** The file `build` writes the document to, in `--out` beside `skeleton.json` and `skeleton.atlas`. */
export const MODEL_DOCUMENT_FILE = 'skeleton.model.json';

/** Keys, as the model holds them: each key's own field order is the compiler's, and a byte for the emitter. */
function keysOf(keys: readonly ModelKey[], where: string): DocValue {
  return plain(keys, where);
}

/** One target's timelines: `[{ name, keys }]`, in the model's order. */
function timelinesOf(timelines: ModelTimelines, where: string): DocValue[] {
  return named(timelines, where, (keys, at) => ({ keys: keysOf(keys, at) }));
}

/** target -> timelines: `[{ name, timelines }]`, in the model's order. */
function targetsOf(targets: ReadonlyMap<string, ModelTimelines>, where: string): DocValue[] {
  return named(targets, where, (timelines, at) => ({ timelines: timelinesOf(timelines, at) }));
}

const BONE_FIELDS = ['name', 'parent', 'length', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY', 'inheritMode', 'skinRequired', 'editor'] as const;
const SLOT_FIELDS = ['name', 'bone', 'setup', 'color', 'dark', 'blend'] as const;
const SEQUENCE_FIELDS = ['count', 'start', 'digits', 'setup', 'atlas'] as const;
const ATLAS_RECT_FIELDS = ['width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight'] as const;
const BINDING_FIELDS = ['bone', 'x', 'y', 'weight'] as const;
const EVENT_FIELDS = ['int', 'float', 'string', 'audio', 'volume', 'balance'] as const;
const CONSTRAINT_KINDS = ['ik', 'transform', 'path', 'physics', 'slider'] as const;
const ATTACHMENT_FIELDS: Readonly<Record<SkinTableEntry['kind'], readonly string[]>> = {
  mesh: ['kind', 'name', 'path', 'color', 'uvs', 'triangles', 'vertices', 'hull', 'edges', 'width', 'height', 'sequence'],
  boundingbox: ['kind', 'name', 'vertexCount', 'vertices', 'editorColor'],
  clipping: ['kind', 'name', 'end', 'convex', 'inverse', 'vertexCount', 'vertices', 'editorColor'],
  path: ['kind', 'name', 'closed', 'constantSpeed', 'vertexCount', 'vertices', 'lengths', 'editorColor'],
  region: ['kind', 'name', 'path', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'width', 'height', 'color', 'sequence', 'atlas'],
  linkedmesh: ['kind', 'name', 'path', 'source', 'skin', 'slot', 'timelines', 'width', 'height', 'color', 'sequence'],
};

function verticesOf(vertices: ModelVertices, where: string): DocValue {
  return vertices.weighted
    ? ordered(vertices, ['weighted', 'bindings'], where, (key, v) =>
        key === 'bindings'
          ? vertices.bindings.map((influences, i) => influences.map((b, j) => ordered(b, BINDING_FIELDS, `${where}.bindings[${i}][${j}]`)))
          : plain(v, `${where}.${key}`),
      )
    : ordered(vertices, ['weighted', 'xy'], where);
}

function attachmentOf(entry: SkinTableEntry, where: string): DocValue {
  const fields = Object.hasOwn(ATTACHMENT_FIELDS, entry.kind) ? ATTACHMENT_FIELDS[entry.kind] : undefined;
  if (fields === undefined) throw new CompileError(`internal: the model document knows no attachment kind "${String(entry.kind)}" at ${where}`, 'CE_MODEL_INTERNAL_ATTACHMENT_KIND');
  if (entry.kind === 'region' && (entry.atlas === undefined) === (entry.sequence === undefined)) {
    throw new CompileError(
      `internal: the region at ${where} carries ${entry.atlas === undefined ? 'neither an atlas rectangle nor a sequence' : 'both an atlas rectangle and a sequence'}; ` +
        'a region states exactly one of the two, and a sequence holds a rectangle per frame (issue #935)', 'CE_MODEL_INTERNAL_REGION_SOURCE',
    );
  }
  return ordered(entry, fields, where, (key, v) => {
    if (key === 'vertices') return verticesOf(v as ModelVertices, `${where}.vertices`);
    if (key === 'sequence') {
      return ordered(v as object, SEQUENCE_FIELDS, `${where}.sequence`, (k, item) =>
        k === 'atlas' ? (item as ModelAtlasRect[]).map((rect, i) => atlasRectOf(rect, `${where}.sequence.atlas[${i}]`)) : plain(item, `${where}.sequence.${k}`),
      );
    }
    if (key === 'atlas') return v === null ? null : atlasRectOf(v as ModelAtlasRect, `${where}.atlas`);
    return plain(v, `${where}.${key}`);
  });
}

/** One rectangle, in `ModelAtlasRect`'s order, every field required. */
function atlasRectOf(rect: ModelAtlasRect, where: string): DocValue {
  for (const key of ATLAS_RECT_FIELDS) {
    if (rect[key] === undefined) throw new CompileError(`internal: the atlas rectangle at ${where} has no ${key}; it states all of [${ATLAS_RECT_FIELDS.join(', ')}]`, 'CE_MODEL_INTERNAL_ATLAS_FIELD_REQUIRED');
  }
  return ordered(rect, ATLAS_RECT_FIELDS, where);
}

function skinOf(skin: ModelSkin, where: string): DocValue {
  return ordered(skin, ['name', 'bones', 'constraints', 'attachments'], where, (key, v) => {
    if (key === 'constraints') return ordered(skin.constraints, CONSTRAINT_KINDS, `${where}.constraints`);
    if (key !== 'attachments') return plain(v, `${where}.${key}`);
    // Both name levels can contain an own __proto__ key.
    return Object.fromEntries(Object.entries(skin.attachments).map(([slot, byPlaceholder]) => {
      const entries = Object.entries(byPlaceholder).map(([placeholder, entry]) =>
        [placeholder, attachmentOf(entry, `${where}.attachments["${slot}"]["${placeholder}"]`)] as const);
      return [slot, Object.fromEntries(entries)] as const;
    }));
  });
}

/** A constraint: `kind`, `name`, `declaredIn`, then every other field in the builder's order, which is a byte for the emitter. */
function constraintOf(constraint: ModelConstraint, where: string): DocValue {
  const { kind, name, declaredIn, ...rest } = constraint;
  return { kind, name, declaredIn, ...(plain(rest, where) as { [key: string]: DocValue }) };
}

function animationOf(animation: CompiledAnimation, where: string): { [key: string]: DocValue } {
  return ordered(animation, ['duration', 'bones', 'slots', 'constraints', 'attachments', 'drawOrder', 'events'], where, (key, v) => {
    const at = `${where}.${key}`;
    switch (key) {
      case 'bones':
      case 'slots':
        return targetsOf(v as ReadonlyMap<string, ModelTimelines>, at);
      case 'constraints': {
        const c = animation.constraints;
        return ordered(c, CONSTRAINT_KINDS, at, (kind, byName) =>
          kind === 'ik' || kind === 'transform'
            ? named(byName as ReadonlyMap<string, ModelKey[]>, `${at}.${kind}`, (keys, k) => ({ keys: keysOf(keys, k) }))
            : targetsOf(byName as ReadonlyMap<string, ModelTimelines>, `${at}.${kind}`),
        );
      }
      case 'attachments':
        return named(animation.attachments, at, (bySlot, s) => ({
          slots: named(bySlot, s, (byAttachment, a) => ({
            attachments: named(byAttachment, a, (timelines, t) =>
              ordered(timelines, ['deform', 'sequence'], t, (k, keys) => keysOf(keys as ModelKey[], `${t}.${k}`)),
            ),
          })),
        }));
      case 'drawOrder':
      case 'events':
        return keysOf(v as ModelKey[], at);
      default:
        return plain(v, at);
    }
  });
}

/** The stage's fields, in the order the Spine header writes them. */
export const MODEL_STAGE_FIELDS = ['x', 'y', 'width', 'height'] as const;
/** The stage box's fields (issue #1168), in `ModelStageBox`'s order. */
export const MODEL_STAGE_BOX_FIELDS = ['slot', 'attachment'] as const;
/** What the `stage` section writes: the four numbers, then the box where the rig asked for one. */
const STAGE_FIELDS: readonly string[] = [...MODEL_STAGE_FIELDS, 'box'];

/**
 * The `editorOrder` section: `{ skins: [{ name, slots }], animations }`,
 * refused by name where it is not a permutation of what the model holds — an
 * order naming a skin, a slot key or an animation the model does not have, or
 * leaving one out, would state an order for another rig.
 */
function editorOrderOf(model: CompiledModel): DocValue {
  const order = model.editorOrder;
  const problems: string[] = [];
  const same = (what: string, stated: readonly string[], held: readonly string[]): void => {
    if (JSON.stringify([...stated].sort()) !== JSON.stringify([...held].sort())) problems.push(`${what} lists [${stated.join(', ')}], the model holds [${held.join(', ')}]`);
  };
  same('editorOrder.skins', order.skins.map((s) => s.name), model.skins.map((s) => s.name));
  for (const [i, entry] of order.skins.entries()) {
    const skin = model.skins.find((s) => s.name === entry.name);
    if (skin !== undefined) same(`editorOrder.skins[${i}] "${entry.name}".slots`, entry.slots, Object.keys(skin.attachments));
  }
  same('editorOrder.animations', order.animations, [...model.animations.keys()]);
  if (problems.length > 0) throw new CompileError(`internal: the model's editor order is not its own: ${problems.join('; ')}`, 'CE_MODEL_INTERNAL_EDITOR_ORDER');
  return {
    skins: order.skins.map((entry, i) => ordered(entry, ['name', 'slots'], `editorOrder.skins[${i}]`)),
    animations: plain(order.animations, 'editorOrder.animations'),
  };
}

/** The model's fields the document writes, after `spec`, in its key order. */
const MODEL_DOCUMENT_FIELDS: readonly string[] = [
  'referenceScale', 'stage', 'bones', 'slots', 'skins', 'constraints', 'events', 'animations', 'editorOrder',
  'images', 'pageGrids', 'droppedStates', 'absentParts', 'meshBones', 'meshes', 'physics', 'deformTransforms', 'trackDerivations', 'rig',
];

/** The model's fields the document leaves out — see `modelDocument`. */
const MODEL_DOCUMENT_LEFT_OUT: readonly string[] = ['setupWorld'];

/**
 * The compiled model as a document: `rigc-compiled/3`, `JSON.stringify(doc,
 * null, 2)` and a newline — the text `build` writes to `skeleton.model.json`,
 * and the record rigc's own posing core reads (`readModel` in
 * `src/core/index.ts`, issue #380, step 2). Its cost in a build is measured in
 * docs/COMPILED_MODEL.md §6 (issue #926).
 *
 * **Key order.** `spec`, then the model's fields in the order this file
 * declares them — `referenceScale` (issue #958), `stage` (issue #1026, the
 * header's four fields or `null`), `bones`, `slots`, `skins`, `constraints`,
 * `events`, `animations`, `editorOrder` (issue #1026, `{ skins: [{ name,
 * slots }], animations }`) — then the fields carried from `CompileResult` in
 * `CarriedFromCompileResult`'s order: `images`, `pageGrids`, `droppedStates`,
 * `absentParts`, `meshBones`, `meshes`, `physics`, `deformTransforms`,
 * `trackDerivations`, `rig`; then `pages`, where each region sits on its page
 * in the atlas written beside it, and each page's `pma` and `scale` (issue
 * #1026) (`pagesOfAtlas`, issue #1016), which is why
 * the atlas text is the third argument; and last `spine`, the digest of the
 * `skeleton.json` written beside it (`spineFileSha256`, issue #968), which is
 * why the Spine text is the second argument. Inside a model record, its interface's field
 * order (`ModelBone`, `ModelSlot`, `ModelSkin`, each attachment kind,
 * `ModelBinding`, `ModelSequence`, `ModelAtlasRect`, `ModelEvent`, `CompiledAnimation`), each
 * field only when the record carries it, and a field the interface does not
 * list refused by name. Three kinds of record keep their own order, because
 * there the order is the value: a constraint's fields after `kind`, `name`,
 * `declaredIn` (the builder's order, which the emitter keeps and which reaches
 * the file where the key-order table has no row), a timeline key's fields
 * (`time`, its channels, `curve`, as the compiler inserted them), and the
 * carried reports, written as `compile` builds them.
 *
 * **Collections.** Every `Map` is an array of `{ name, … }` in the map's
 * order, and that order is the model's own: bones parents first (a weighted
 * binding's index counts in it), slots the draw order (a draw-order offset
 * counts in it), skins, constraints, events and animations in the spec's
 * declared order, timelines and keys in the order they are applied. A skin's
 * attachment table stays an object keyed slot -> placeholder, as the model
 * holds it. An animation writes `bones` and `slots` as `[{ name, timelines:
 * [{ name, keys }] }]`, its `ik` and `transform` constraints as `[{ name, keys
 * }]` and the other three kinds like a bone, and `attachments` as `[{ name:
 * skin, slots: [{ name, attachments: [{ name, deform?, sequence? }] }] }]`;
 * the physics timeline that names no constraint keeps the model's name for it,
 * `*` (`EVERY_GLOBAL_PHYSICS`), not the empty name Spine spells it with.
 *
 * **Numbers** are written exactly as the model holds them, so nothing is
 * re-rounded here; which of them are float32 values, and how a reader reads
 * the rest, is the header's 🔸. A number JSON cannot carry exactly — `-0`,
 * `NaN`, an infinity — is refused by its path (`plain`).
 *
 * 🔒 **Every number the document spells is on one of two grids**: a fixed
 * point of the compiler's float32 spelling (`f32(x) === x` — the shortest
 * decimal naming a float, which is not the float's own double) or of the
 * six-decimal grid (`Math.round(x·1e6)/1e6 === x`). `MX01` in `selftest.ts`
 * holds it over every document the tree's recipes build, with a full double
 * planted to turn it red by its path. One field is the rig spec's number
 * carried unchanged rather than computed, `referenceScale` (issue #958): the
 * runtime reads the header's double, so rounding it here would pose another
 * skeleton; it is on a grid when the spec wrote it on one. A number on neither grid is a full
 * double whose last digits are the platform libm's, which is how the rule was
 * found (issue #942): `meshes[].depth.ceiling` carried `turnCeiling`'s fold
 * figures (`src/depth.ts`) as full doubles from `Math.atan` and the depth
 * tone, and `gallery/look`'s document differed between macOS and the Linux
 * runner by exactly `/meshes/0/depth/ceiling/pitch/negative/{degrees,p1}`,
 * `26.935130523311` against `26.935130523311003`, while its Spine files were
 * identical. Those figures are reported on the six-decimal grid now, and a
 * one-ulp `Math.atan` perturbation either way moves no byte of that document.
 *
 * ⚠️ A grid absorbs a difference in a value, not in a choice. Perturbing
 * `Math.pow` by one ulp moved `gallery/look`'s document until issue #949: the
 * depth tone reaches every `z`, two triangles whose fold angles round to the
 * same six-decimal value traded places as the minimum, and the fold named the
 * other triangle, with its own `depthStep` and `stepShare`. The minimum is
 * now chosen on the six-decimal grid with the lowest triangle ordinal taking
 * a tie (`src/depth.ts`'s `foldPrecedes`), and a one-ulp perturbation of
 * sixteen libm functions, either way, moves no leaf of any gallery document
 * (`TB02`). What is left is a value within one ulp of a rounding boundary.
 *
 * **Left out, and why.** Each is something the model holds that is not a
 * statement about the rig:
 *
 *   - `setupWorld` — computed from `bones` by `computeWorldTransforms`
 *     (`src/transform.ts`), so it states nothing `bones` does not, and a core
 *     is to compute it rather than read it; and it is the one field that can
 *     hold a `-0` (a bone's `c` is `sin 0 · scaleX`, which is `-0` at a
 *     `scaleX` of −1), which JSON cannot spell. (A root's `b` was `-sin 0`
 *     until issue #1021; under the runtime's arithmetic it is `cos 90°` at
 *     pi = 3.1415927, −2.3e-8.)
 *   - `images[].absPath` — where the part was on this machine's disk, for the
 *     size assertions.
 *   - `droppedStates[].why` — the sentence names the `--atlas-in` file by its
 *     absolute path.
 *
 * What the Spine emitter adds (`emitSkeleton`'s header, its spellings and
 * omissions) is not in the model and so not here — except the two things the
 * Spine files were the only place of until issue #1026, which the model now
 * holds and the emitter reads from it: the stage, and the orders the editor
 * lists skins, slot keys and animations in (`editorOrder`, computed by the
 * functions the emitter is handed). The header's `spine`, `fps`, `images` and
 * `audio` are still the emitter's alone.
 */
export function modelDocument(model: CompiledModel, skeletonText: string, atlasText: string): string {
  for (const key of Object.keys(model)) {
    if (!MODEL_DOCUMENT_FIELDS.includes(key) && !MODEL_DOCUMENT_LEFT_OUT.includes(key)) {
      throw new CompileError(`internal: the model document has no place for the model's field "${key}"; it writes [${MODEL_DOCUMENT_FIELDS.join(', ')}] and leaves out [${MODEL_DOCUMENT_LEFT_OUT.join(', ')}]`, 'CE_MODEL_INTERNAL_DOCUMENT_FIELD');
    }
  }
  const doc: { [key: string]: DocValue } = {
    spec: MODEL_DOCUMENT_SPEC,
    referenceScale: plain(model.referenceScale, 'referenceScale'),
    stage: model.stage === null ? null : ordered(model.stage, STAGE_FIELDS, 'stage', (key, v) => (key === 'box' ? ordered(v as object, MODEL_STAGE_BOX_FIELDS, 'stage.box') : plain(v, `stage.${key}`))),
    bones: model.bones.map((bone, i) =>
      ordered(bone, BONE_FIELDS, `bones[${i}]`, (key, v) => (key === 'editor' ? ordered(v as object, ['color', 'icon'], `bones[${i}].editor`) : plain(v, `bones[${i}].${key}`))),
    ),
    slots: model.slots.map((slot, i) => ordered(slot, SLOT_FIELDS, `slots[${i}]`)),
    skins: model.skins.map((skin, i) => skinOf(skin, `skins[${i}]`)),
    constraints: model.constraints.map((constraint, i) => constraintOf(constraint, `constraints[${i}]`)),
    events: named(model.events, 'events', (event, at) => ordered(event, EVENT_FIELDS, at)),
    animations: named(model.animations, 'animations', (animation, at) => animationOf(animation, at)),
    editorOrder: editorOrderOf(model),
    images: plain(model.images.map(({ absPath: _absPath, ...image }) => image), 'images'),
    pageGrids: plain(model.pageGrids, 'pageGrids'),
    droppedStates: plain(model.droppedStates.map(({ why: _why, ...state }) => state), 'droppedStates'),
    absentParts: plain(model.absentParts, 'absentParts'),
    meshBones: plain(model.meshBones, 'meshBones'),
    meshes: plain(model.meshes, 'meshes'),
    physics: plain(model.physics, 'physics'),
    deformTransforms: plain(model.deformTransforms, 'deformTransforms'),
    trackDerivations: plain(model.trackDerivations, 'trackDerivations'),
    rig: plain(model.rig, 'rig'),
    pages: plain(pagesOfAtlas(atlasText), 'pages'),
    spine: { sha256: spineFileSha256(skeletonText) },
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/**
 * The compiled-model reader and setup pose entry points. See
 * `./index/setup-readout.ts` for the core's measured output contract.
 */
import type { ModelBone, ModelEditorOrder, ModelPage, ModelSlot, ModelStage, ModelVertices } from '../model.ts';
import { worldTransforms, type CoreWorld } from './world.ts';
import { readAnimationTimelines, type CoreAnimationTimelines } from './animation.ts';
import { readEventDefs, type EventsFired } from './events.ts';
import { poseGeometry, type CoreAttachmentRow, type CoreClipRow, type DeformedVertexPoser, type DrawWalk, type MeshArraysOf, type RegionPoser, type ShownGeometry, type VertexPoser } from './vertices.ts';
import type { CoreClippedRow, ShapeClipper, TriangleClipper } from './clipping.ts';
import { applyConstraints, constraintsAbsentWhy, readConstraintRecord, readConstraintTimelines, solverRules, type ConstraintPlant, type CoreConstraintRecord, type CoreConstraintTimelines, type SolverRules } from './constraints.ts';
import { readPathRecord } from './constraints_path.ts';
import { readPhysicsRecord, type PhysicsStepContext, type PhysicsStepper } from './constraints_physics.ts';
import { appliedSkins, CORE_ALL_SKINS, listedByAppliedSkin, lookupSkins, slotTimelinesApply, type SlotTimelineGate } from './skins.ts';
import { applySliderSlots, readSliderRecord, type SliderApplication, type SlotPoseState } from './constraints_slider.ts';
import { attachmentStates, type DeformBlender, type DeformEvaluator, type SequenceEvaluator } from './deform.ts';
import { drawOrderAt, type DrawOrderEvaluator } from './draw_order.ts';

import { readAnimationRoster } from './index/animation-roster.ts';
import { attachmentRecord, attachmentTable, linkProblems, readAttachment, sourceOfDoc as sourceReader, type CoreSkin } from './index/attachments.ts';
import { declareName, isRecord } from './index/fields.ts';
import { readEditorOrder, readSections } from './index/metadata.ts';
import { readBones, readSlots } from './index/skeleton.ts';
import { readSkins } from './index/skin-tables.ts';
import { CORE_CONSTRAINT_KINDS, CORE_DOCUMENT_SPEC, CoreInputError, type CoreConstraintKind } from './index/schema.ts';
import {
  gridRound, readBlend, readColour, type BlendReader, type ColourReader, type CoreBoneRow, type CoreSlotRow, type StageHooks, type StatedColour,
} from './index/readout.ts';
import { boneRows, setupAbsences } from './index/setup-readout.ts';
import { activeBonesOf, coloursOf, shownAttachmentOf, shownRow, type ShownResolution } from './index/view-cache.ts';

export * from './index/schema.ts';
export * from './index/readout.ts';
export type { CoreAttachment, CoreSkin } from './index/attachments.ts';
export { NOT_ADMITTED } from './index/setup-readout.ts';
export { shownRow, type CoreShown, type ShownResolution } from './index/view-cache.ts';

/** One constraint, as far as these constructs read it: its kind and name, a slider's animation, and an ik or transform constraint's record (`./constraints.ts`). */
export interface CoreConstraint {
  kind: CoreConstraintKind;
  name: string;
  /** The animation a slider applies — the one constraint kind measured to pose a slot (the slots' ⚠️). */
  animation?: string;
  /** The constraint read field by field (construct 5, issue #938): ik and transform (`./constraints.ts`), physics (`./constraints_physics.ts`), slider (`./constraints_slider.ts`). */
  record?: CoreConstraintRecord;
}

/** One animation: its name, the slots its timelines key, its timelines as construct 4 reads them (`./animation.ts`), and its constraint timelines (`./constraints.ts`). */
export interface CoreAnimation {
  name: string;
  slots: string[];
  timelines: CoreAnimationTimelines;
  constraints: CoreConstraintTimelines;
  /** Every attachment a `deform` timeline keys, as `skin/slot/attachment` — what a path constraint walking a deformed path needs to know (`./constraints_path.ts`). */
  deforms: string[];
}

/**
 * A `rigc-compiled/3` (or `/2`, or `/1`) document, read. `bones` and `slots` are checked field by
 * field against the writer's own records; skins and constraints are read as
 * far as their names and memberships, and every other section is only
 * required to be present — no construct this card admits reads it.
 */
export interface CompiledDocument {
  spec: string;
  /**
   * The skin the document is posed under (issue #932, `./skins.ts`): `all` —
   * every skin merged, the oracle's `--skin all` and `readModel`'s reading —
   * one skin's name, `underSkin`'s, or `null` — no skin set, the runtime's
   * `Skeleton.skin` before `setSkin` is called (`underNoSkin`, issue #1051).
   */
  skin: string | null;
  /** The skeleton's reference scale (issue #958), which every physics record carries too (`CorePhysicsRecord.referenceScale`). */
  referenceScale: number;
  bones: ModelBone[];
  slots: ModelSlot[];
  skins: CoreSkin[];
  constraints: CoreConstraint[];
  animations: CoreAnimation[];
  /** The digest of the `skeleton.json` `build` wrote beside the document (issue #968) — what a render holds the file beside it to before posing it here. */
  spine: { sha256: string };
  /**
   * Every page of the atlas `build` wrote beside the document and every region
   * on it, in file order (issue #1016) — where each drawing sits, which the
   * draw's page UVs read. `null` for a `rigc-compiled/1` document, which does
   * not state it. A `rigc-compiled/3` document's pages carry `pma` and `scale`
   * too (issue #1026); a `/2` document's carry neither.
   */
  pages: ModelPage[] | null;
  /**
   * What a `rigc-compiled/3` document states that only the Spine files beside
   * a `/2` or `/1` document hold (issue #1026): the setup-pose box the header
   * declares, or `null` for none, and the order the editor lists skins, their
   * slot keys and animations in. `null` for a `/2` or `/1` document.
   */
  stated: CoreStated | null;
}

/** A `rigc-compiled/3` document's `stage` and `editorOrder`, read (`CompiledDocument.stated`). */
export interface CoreStated {
  stage: ModelStage | null;
  editorOrder: ModelEditorOrder;
}

function readConstraints(value: unknown, animations: readonly CoreAnimation[], bones: readonly ModelBone[], names: ReadonlySet<string>, slots: readonly ModelSlot[], referenceScale: number, problems: string[]): CoreConstraint[] {
  if (!Array.isArray(value)) {
    problems.push('constraints is not a list');
    return [];
  }
  if (value.length === 0) return [];
  const slotBones = new Map(slots.map((s) => [s.name, s.bone]));
  const parents = new Map(bones.map((b) => [b.name, b.parent]));
  const out: CoreConstraint[] = [];
  // Constraint identities are scoped by kind across both declaration sources (#692).
  const seen = new Map<string, string>();
  value.forEach((raw, i) => {
    const where = `constraints[${i}]`;
    if (!isRecord(raw)) {
      problems.push(`${where} is not an object`);
      return;
    }
    const kind = CORE_CONSTRAINT_KINDS.find((k) => k === raw.kind);
    if (kind === undefined) problems.push(`${where}: kind is ${JSON.stringify(raw.kind)}, none of ${CORE_CONSTRAINT_KINDS.join(', ')}`);
    declareName(seen, raw.name, where, problems, kind ?? null);
    if (raw.declaredIn !== 'rig' && raw.declaredIn !== 'motion') problems.push(`${where}: declaredIn is ${JSON.stringify(raw.declaredIn)}, not "rig" or "motion"`);
    let record: CoreConstraintRecord | undefined;
    if (typeof raw.name === 'string') {
      const at = `${where} "${raw.name}"`;
      if (kind === 'ik' || kind === 'transform') record = readConstraintRecord(raw, kind, raw.name, at, names, parents, problems);
      else if (kind === 'path') record = readPathRecord(raw, raw.name, at, names, slotBones, problems);
      else if (kind === 'physics') record = readPhysicsRecord(raw, raw.name, at, names, referenceScale, problems);
      else if (kind === 'slider') record = readSliderRecord(raw, raw.name, at, bones, animations, problems);
    }
    if (kind !== undefined && typeof raw.name === 'string') out.push({ kind, name: raw.name, ...(kind === 'slider' && typeof raw.animation === 'string' ? { animation: raw.animation } : {}), ...(record !== undefined ? { record } : {}) });
  });
  return out;
}

/**
 * Read a `rigc-compiled/3` document — or a `rigc-compiled/2` one, which has
 * no `stage`, `editorOrder` or page `pma`/`scale` and is read with `stated:
 * null`, or a `rigc-compiled/1` one, which has no `pages` either and is read
 * with `pages: null` — from its text, refusing by name a text
 * that is not JSON, a wrong `spec`, a missing section (`referenceScale`
 * among them, issue #958), a section the document does not have, a
 * `referenceScale` that is not a finite number, and — in the records these constructs read (bones, slots,
 * skins and their attachment tables) — a field the writer does not write (the
 * writer's own rule, `ordered` in `src/model.ts`, mirrored), a value of the
 * wrong type, a colour spelled other than six or eight hex digits, a parent
 * declared after its child and a name that resolves to nothing. Every problem
 * is collected and thrown once.
 */
export function readModel(text: string, where = 'the model document'): CompiledDocument {
  const problems: string[] = [];
  const { value, spec, pages, stage, referenceScale, spine } = readSections(text, where, problems);
  const bones = readBones(value.bones, problems);
  const names = new Set(bones.map((b) => b.name));
  const slots = readSlots(value.slots, names, problems);
  const slotNames = new Set(slots.map((x) => x.name));
  const skins = readSkins(value.skins, names, slotNames, problems, (raw, kind, at) => readAttachment(raw, kind, at, names, slotNames, problems));
  problems.push(...linkProblems(skins));
  const events = readEventDefs(value.events, problems);
  const roster = readAnimationRoster(
    value.animations, slotNames,
    (raw, label) => readAnimationTimelines(raw, label, names, slots, problems, { skins, events }),
    problems,
  );
  const animations = roster.map(({ name, slots, timelines, deforms }): CoreAnimation =>
    ({ name, slots, timelines, constraints: { ik: [], transform: [], path: [], physics: 0, slider: [] }, deforms }),
  );
  const constraints = readConstraints(value.constraints, animations, bones, names, slots, referenceScale, problems);
  // Each skin's constraint lists name a constraint of that kind: the runtime's loader refuses any other name (`./skins.ts`).
  for (const skin of skins) {
    for (const kind of CORE_CONSTRAINT_KINDS) {
      for (const name of skin.constraints[kind]) {
        if (!constraints.some((c) => c.kind === kind && c.name === name)) problems.push(`skin "${skin.name}".constraints.${kind}: "${name}" is not a ${kind} constraint of this document — the runtime refuses the file ("Couldn't find … constraint ${name} for skin ${skin.name}.")`);
      }
    }
  }
  roster.forEach(({ raw, index }, i) => {
    const animation = animations[i];
    animation.constraints = readConstraintTimelines(raw.constraints, `animations[${index}] "${animation.name}"`, constraints, problems);
  });
  // A slider's physics timelines are its animation's (issue #1049), read only now.
  for (const c of constraints) {
    const r = c.record;
    if (r?.kind === 'slider') r.physics = animations.find((a) => a.name === r.animation)?.constraints.physicsKeyed ?? [];
  }
  const editorOrder = spec === CORE_DOCUMENT_SPEC && Object.hasOwn(value, 'editorOrder') ? readEditorOrder(value.editorOrder, skins, animations, problems) : null;
  if (problems.length > 0) throw new CoreInputError(`${where}: ${problems.length} problem(s): ${problems.join('; ')}`);
  const stated: CoreStated | null = editorOrder === null ? null : { stage, editorOrder };
  const doc: CompiledDocument = { spec, skin: CORE_ALL_SKINS, referenceScale, bones, slots, skins, constraints, animations, spine: { sha256: spine }, pages, stated };
  resolveSkinView(doc);
  return doc;
}

/**
 * The document posed under one skin (issue #932): `name` is `all` — every
 * skin merged, `readModel`'s reading — or a skin of the document, refused by
 * name otherwise. The skins, rosters and records are the document's own; the
 * constraint records are copied, so each view carries its own reading of
 * which constraints apply and what a path walks (`resolveSkinView`).
 */
export function underSkin(doc: CompiledDocument, name: string): CompiledDocument {
  if (name !== CORE_ALL_SKINS && !doc.skins.some((k) => k.name === name)) {
    throw new CoreInputError(`--skin ${JSON.stringify(name)}: no such skin; this document declares [${doc.skins.map((k) => k.name).join(', ') || 'none'}] (or pass ${CORE_ALL_SKINS})`);
  }
  const view: CompiledDocument = { ...doc, skin: name, constraints: doc.constraints.map((c) => (c.record === undefined ? c : { ...c, record: { ...c.record } as CoreConstraintRecord })) };
  resolveSkinView(view);
  return view;
}

/**
 * The document posed with no skin set (issue #1051): no skin's `bones` or
 * constraint lists applied — the default skin's included — and every slot
 * resolved through the default skin alone, or through nothing where the
 * document declares none (`./skins.ts`, *No skin set*, for the measurement).
 * The view a fresh skeleton is in: `render` without `--skin`, A10's walk and
 * `validate()`'s poses (`noSkinView` in `src/render_core.ts`).
 */
export function underNoSkin(doc: CompiledDocument): CompiledDocument {
  const view: CompiledDocument = { ...doc, skin: null, constraints: doc.constraints.map((c) => (c.record === undefined ? c : { ...c, record: { ...c.record } as CoreConstraintRecord })) };
  resolveSkinView(view);
  return view;
}

/**
 * What a skin view decides on the constraint records: whether an applied
 * skin's list names each (`listedBySkin`, `./skins.ts`), and what each path
 * constraint walks — the curve its slot shows at setup, or why that cannot
 * be told (`unresolved`) — and which bones its slot reads (`slotDeps`).
 */
function resolveSkinView(doc: CompiledDocument): void {
  for (const c of doc.constraints) if (c.record !== undefined) c.record.listedBySkin = listedByAppliedSkin(doc, c.kind, c.name);
  // A path constraint walks what its slot shows at setup (construct 5's second cut, `./constraints_path.ts`).
  for (const c of doc.constraints) {
    const r = c.record;
    if (r?.kind !== 'path') continue;
    r.path = null;
    r.unresolved = null;
    const slot = doc.slots.find((s) => s.name === r.slot) as ModelSlot;
    const shown = shownAttachment(doc, slot);
    // Under `all`, the last skin in the file's order supplies the curve. The
    // model cannot settle a disagreement. A named skin has a fixed precedence.
    const placeholder = slot.setup;
    const fills = doc.skin !== CORE_ALL_SKINS || placeholder === null ? [] : doc.skins.flatMap((skin) => {
      const g = attachmentRecord(skin, slot.name, placeholder)?.geometry;
      return g === undefined ? [] : [{ skin: skin.name, g: JSON.stringify(g) }];
    });
    if (fills.length > 1 && fills.some((f) => f.g !== fills[0].g)) r.unresolved = `path constraint "${r.name}" walks slot "${r.slot}", whose placeholder "${slot.setup}" skins ${fills.map((x) => `"${x.skin}"`).join(', ')} fill differently — which one --skin all shows is the Spine file's skin order, not the model's; the per-skin dumps (--skin <name>) judge it`;
    else if (shown !== null && 'conflict' in shown) r.unresolved = `path constraint "${r.name}" walks slot "${r.slot}", whose placeholder "${slot.setup}" skins ${shown.conflict.map((x) => `"${x.skin}"`).join(', ')} fill differently — which one --skin all shows is the Spine file's skin order, not the model's; the per-skin dumps (--skin <name>) judge it`;
    else if (shown !== null && shown.record.geometry?.kind === 'path') {
      const g = shown.record.geometry;
      r.path = { vertices: g.vertices, closed: g.closed, constantSpeed: g.constantSpeed, lengths: g.lengths };
    }
    const deps: string[] = [];
    for (const skin of lookupSkins(doc)) {
      for (const record of Object.values(attachmentTable(skin, r.slot) ?? {})) {
        const g = record.geometry;
        if (g?.kind !== 'path') continue;
        for (const b of g.vertices.weighted ? g.vertices.bindings.flatMap((v) => v.map((x) => x.bone)) : [r.slotBone]) if (!deps.includes(b)) deps.push(b);
      }
    }
    r.slotDeps = deps;
  }
}

/** What computes the world transforms: the core's own `worldTransforms` (`./world.ts`) unless a caller passes another. */
export type SetupEvaluator = (bones: readonly ModelBone[], active: ReadonlySet<string>) => Map<string, CoreWorld>;

/** What resolves a slot's setup attachment: `shownAttachment` unless a caller passes another. */
export type ShownResolver = (doc: CompiledDocument, slot: ModelSlot) => ShownResolution;

/**
 * What the core poses with, each part replaceable. The core suite's plants
 * pass a copy of one of them — a mode's sign flipped, the wrong skin, a
 * channel misread — and nothing else passes any.
 */
export interface CorePlant {
  /** Optional read of the solved local channels and applied slider mappings; never modifies the pose. */
  readLocals?: (bones: readonly ModelBone[], sliders: readonly SliderApplication[]) => void;
  evaluate?: SetupEvaluator;
  shown?: ShownResolver;
  colour?: ColourReader;
  /** A slot's blend mode (`readBlend`). */
  blend?: BlendReader;
  /** A region's corners (`regionCorners` in `./vertices.ts`). */
  region?: RegionPoser;
  /** A vertex array's world positions (`worldVertices` in `./vertices.ts`). */
  vertices?: VertexPoser;
  /** A deformed vertex array's world positions (`deformedWorldVertices` in `./vertices.ts`). */
  deformedVertices?: DeformedVertexPoser;
  /** A drawn mesh's read-only UVs and triangles (`meshArraysOf` in `./vertices.ts`) — the raw entry's `drawn`; nothing but a control passes one. */
  meshArrays?: MeshArraysOf;
  /** The ik, transform and path constraints as posed, rewritten before they are applied (`./constraints.ts`). */
  constraints?: ConstraintPlant;
  /** Issue #979's solver rules, one planted back to the reading before it (`RUNTIME_SOLVER_RULES` in `./constraints.ts`). */
  solver?: Partial<SolverRules>;
  /** A deform timeline's array at a time (`deformAt` in `./deform.ts`). */
  deform?: DeformEvaluator;
  /** A slider's deform over the current one (`blendDeform` in `./deform.ts`). */
  deformBlend?: DeformBlender;
  /** A sequence timeline's frame at a time (`sequenceFrameAt` in `./deform.ts`). */
  sequence?: SequenceEvaluator;
  /** A draw-order timeline's order at a time (`drawOrderAt` in `./draw_order.ts`). */
  drawOrder?: DrawOrderEvaluator;
  /** The events fired between two samples (`eventsFired` in `./events.ts`). */
  events?: EventsFired;
  /** The stepped phase's step of one physics constraint (`stepPhysics` in `./constraints_physics.ts`). */
  physicsStep?: PhysicsStepper;
  /** One attachment's triangles against a clip polygon (`clipTriangles` in `./clipping.ts`). */
  clip?: TriangleClipper;
  /** One attachment's triangles against any clip the core draws (`clipThrough` in `./clipping.ts`) — the drawn rows the raw entry hands the render. */
  through?: ShapeClipper;
  /** Whether a slot's timelines apply (`slotTimelinesApply` in `./skins.ts`). */
  slotTimelines?: SlotTimelineGate;
  /**
   * Not a plant: what every number of a row is written as — `gridRound` (the
   * oracle's grid) unless the raw entry (`./raw.ts`, issue #966) passes
   * `rawNumber`, the unrounded double.
   */
  round?: (v: number) => number | null;
  /** Per-stage instrumentation callbacks for `tools/pose_bench.ts` (issue #1589); absent on every uninstrumented walk. */
  stage?: StageHooks;
}

/** The document's ik, transform and path constraint records, in its order — what `applyConstraints` runs. */
export function constraintRecords(doc: CompiledDocument): CoreConstraintRecord[] {
  const records: CoreConstraintRecord[] = [];
  doc.constraints.forEach((c) => {
    if (c.record !== undefined) records.push(c.record);
  });
  return records;
}

/** Bones active under this skin view, derived once per view object. */
export function activeBones(doc: CompiledDocument): ReadonlySet<string> {
  return activeBonesOf(doc, appliedSkins);
}

/** The view's cached reader for stated colours. */
export function viewColours(doc: CompiledDocument): (hex: string) => StatedColour {
  return coloursOf(doc);
}

/** The attachment a slot shows, or a conflict between skins filling its placeholder. */
export function shownAttachment(doc: CompiledDocument, slot: ModelSlot, placeholder: string | null = slot.setup): ShownResolution {
  return shownAttachmentOf(doc, slot, placeholder, CORE_ALL_SKINS, lookupSkins);
}

/** A linked mesh's source vertices, or why its source does not resolve. */
export function sourceOfDoc(doc: CompiledDocument): (skin: string, slot: string, source: string) => ModelVertices | string {
  return sourceReader(doc);
}

/** The oracle's `setup` block as the core writes it: bones, slots, attachments and clips posed or absent, the draw order absent. */
export interface CoreSetup {
  bones: CoreBoneRow[] | null;
  slots: CoreSlotRow[] | null;
  drawOrder: string[] | null;
  attachments: CoreAttachmentRow[] | null;
  clips: CoreClipRow[] | null;
  /** The triangles drawn under a clip, as the clipper returns them (issue #964, `./clipping.ts`). */
  clipped: CoreClippedRow[] | null;
}

/**
 * The setup pose of every bone and every slot, in the oracle's row shapes and
 * rounding, and every block the core leaves absent with its reason (`absent`,
 * in document order). Bones are absent when the document declares a
 * constraint (the header's ⚠️), with the kinds and counts named; slots are
 * absent when a slot's setup placeholder is filled by skins that disagree
 * (the slots' ⚠️), with each such slot named. The attachments' world vertices
 * and the clipping polygons (`./vertices.ts`, issue #931) are absent when
 * either of those is — they go through the bones' world matrices and follow
 * what each slot shows — and the attachments also when a shown region's atlas
 * rectangle is `null`, every such slot named.
 */
export function poseSetup(doc: CompiledDocument, plant: CorePlant = {}, physics?: PhysicsStepContext): { setup: CoreSetup; absent: Array<[string, string]>; world: Map<string, CoreWorld> | null; shown: ShownGeometry[] | null } {
  const evaluate = plant.evaluate ?? worldTransforms;
  const resolve = plant.shown ?? shownAttachment;
  const colour = plant.colour ?? readColour;
  const blend = plant.blend ?? readBlend;
  const round = plant.round ?? gridRound;
  const bonesWhy = constraintsAbsentWhy(doc, solverRules(plant.solver));
  let bones: CoreBoneRow[] | null = null;
  let setupWorld: Map<string, CoreWorld> | null = null;
  // Each slider as it was applied, in constraint order — what the slots are posed from (`./constraints_slider.ts`).
  const applied: SliderApplication[] = [];
  if (bonesWhy === null) {
    const active = activeBones(doc);
    const records = constraintRecords(doc);
    setupWorld = applyConstraints(doc.bones, evaluate(doc.bones, active), active, plant.constraints ? plant.constraints(records) : records, null, applied, physics, plant.readLocals === undefined ? undefined : (state) => plant.readLocals?.(state.bones, applied), solverRules(plant.solver));
    bones = boneRows(doc.bones, setupWorld, active, round);
  }
  const conflicts: string[] = [];
  const slotRows: CoreSlotRow[] = [];
  const liveBones = activeBones(doc);
  const slotGate = plant.slotTimelines ?? slotTimelinesApply;
  for (const slot of doc.slots) {
    const pose: SlotPoseState = {
      placeholder: slot.setup,
      light: slot.color === undefined ? [1, 1, 1, 1] : [...colour(slot.color)],
      dark: slot.dark === undefined ? null : readColour(slot.dark).slice(0, 3),
    };
    // A slot on an inactive bone is not animated, by a slider either (`./skins.ts`).
    if (slotGate(doc, slot, liveBones)) applySliderSlots(slot.name, pose, applied);
    const posedRecord: ModelSlot = { ...slot, setup: pose.placeholder };
    const shown = pose.placeholder === null ? null : resolve(doc, posedRecord);
    if (shown !== null && 'conflict' in shown) {
      conflicts.push(`slot "${slot.name}" placeholder "${pose.placeholder}" is filled by skins ${shown.conflict.map((c) => `"${c.skin}" (shows ${JSON.stringify(c.shown)}, path ${JSON.stringify(c.path)})`).join(', ')}`);
      continue;
    }
    const row = shown === null ? null : shownRow(shown);
    const [r, g, b, a] = pose.light;
    const dark = pose.dark;
    slotRows.push([
      slot.name,
      row === null ? null : row.name,
      round(r), round(g), round(b), round(a),
      dark === null ? null : [round(dark[0]), round(dark[1]), round(dark[2])],
      row === null ? null : row.path,
      blend(slot),
    ]);
  }
  const slotsWhy = (bonesWhy === null ? null : slidersWhy(doc)) ?? (conflicts.length === 0
    ? null
    : `${conflicts.join('; ')} — under --skin all the LAST of them in the Spine file's skin order wins, and that order is the emitter's (default first, the rest in the editor's order), not the model's; the per-skin dumps (--skin <name>) judge it`);
  const slots = slotsWhy === null ? slotRows : null;
  const upstream = [bonesWhy === null ? null : `setup.bones is absent (${bonesWhy}), and every vertex goes through a bone's world matrix`, slotsWhy === null ? null : 'setup.slots is absent, so what a slot shows is not posed'].filter((x): x is string => x !== null);
  // The draw order: the slot order, then each slider's draw-order key (`./draw_order.ts`), which needs the sliders' times, read off the bones.
  const orderWhy = bonesWhy === null ? null : slidersKeyingWhy(doc, 'drawOrder');
  let drawOrder: string[] | null = null;
  let order: number[] | null = null;
  if (orderWhy === null) {
    for (const app of applied) order = (plant.drawOrder ?? drawOrderAt)(doc.slots.length, app.timelines.drawOrder, app.at) ?? order;
    drawOrder = order === null ? doc.slots.map((s) => s.name) : order.map((i) => doc.slots[i].name);
  }
  let attachments: CoreAttachmentRow[] | null = null;
  let clips: CoreClipRow[] | null = null;
  let clipsWhy: string | null = upstream.length === 0 ? null : upstream.join('; ');
  let attachmentsWhy: string | null = clipsWhy;
  let clipped: CoreClippedRow[] | null = null;
  let clippedWhy: string | null = clipsWhy ?? orderWhy;
  // What the raw entry reads past the rows (issue #966, `./raw.ts`): the unrounded world transforms and the shown records in draw order.
  let shownInOrder: ShownGeometry[] | null = null;
  if (clipsWhy === null && setupWorld !== null && drawOrder !== null) {
    const world = setupWorld;
    // Each slot's shown record, with what the sliders' deform and sequence timelines set on it (`./deform.ts`), in the draw order.
    // From the setup placeholders; `attachmentStates` applies each slider's attachment key, then its deform and sequence keys, in order.
    const placeholders = new Map(doc.slots.map((sl) => [sl.name, sl.setup]));
    const states = attachmentStates(doc, resolve, placeholders, null, applied, plant);
    // attachmentStates returns a fresh array in slot order. Only a slider key can change that order.
    const shown = states.shown;
    if (order !== null) {
      const rank = new Map(drawOrder.map((n, i) => [n, i]));
      shown.sort((a, b) => (rank.get(a.slot) ?? 0) - (rank.get(b.slot) ?? 0));
    }
    shownInOrder = states.why.length === 0 ? shown : null;
    const posed = poseGeometry(shown, world, sourceOfDoc(doc), round, { region: plant.region, vertices: plant.vertices }, drawWalkOf(doc, drawOrder, plant));
    const stateWhy = states.why.length === 0 ? null : `${states.why.join('; ')}`;
    attachments = stateWhy === null ? posed.attachments : null;
    attachmentsWhy = stateWhy ?? posed.attachmentsWhy;
    clips = stateWhy === null ? posed.clips : null;
    clipsWhy = stateWhy;
    clipped = stateWhy === null ? posed.clipped : null;
    clippedWhy = stateWhy ?? posed.clippedWhy;
  }
  const absent = setupAbsences({
    'setup.bones': bonesWhy,
    'setup.slots': slotsWhy,
    'setup.drawOrder': orderWhy,
    'setup.attachments': attachmentsWhy,
    'setup.clips': clipsWhy,
    'setup.clipped': clippedWhy,
  });
  return { setup: { bones, slots, drawOrder, attachments, clips, clipped }, absent, world: setupWorld, shown: shownInOrder };
}

/** What the clipped block's draw walk reads (`DrawWalk` in `./vertices.ts`): the draw order, the active bones, and a linked mesh's source triangles. */
export function drawWalkOf(doc: CompiledDocument, order: readonly string[], plant: CorePlant = {}): DrawWalk {
  const active = activeBones(doc);
  return {
    order,
    active,
    meshOf: (skin, slot, source) => {
      const found = doc.skins.find((k) => k.name === skin);
      const g = found === undefined ? undefined : attachmentRecord(found, slot, source)?.geometry;
      return g?.kind === 'mesh' ? { uvs: g.uvs, triangles: g.triangles } : undefined;
    },
    ...(plant.clip === undefined ? {} : { clip: plant.clip }),
    ...(plant.through === undefined ? {} : { through: plant.through }),
  };
}

/** Why a block a slider's animation keys cannot be posed because the bones its time is read from are absent, or null: `drawOrder` for the draw order. */
export function slidersKeyingWhy(doc: CompiledDocument, group: 'drawOrder'): string | null {
  const keyed = doc.constraints.flatMap((c) => {
    if (c.kind !== 'slider') return [];
    const anim = doc.animations.find((a) => a.name === c.animation);
    return anim !== undefined && anim.timelines[group].length > 0 ? [`slider "${c.name}" applies animation "${c.animation}", which keys the draw order`] : [];
  });
  return keyed.length === 0 ? null : `${keyed.join('; ')} — a slider's time is read off the bones, which are absent`;
}

/** Why the setup slots cannot be posed because a slider poses them and the bones its time is read from are absent, or null when no slider's animation keys a slot. */
function slidersWhy(doc: CompiledDocument): string | null {
  const keyed = doc.constraints.flatMap((c) => {
    if (c.kind !== 'slider') return [];
    const slots = doc.animations.find((a) => a.name === c.animation)?.slots ?? [];
    return slots.length === 0 ? [] : [`slider "${c.name}" applies animation "${c.animation}", which keys slot(s) ${slots.map((x) => `"${x}"`).join(', ')}`];
  });
  return keyed.length === 0 ? null : `${keyed.join('; ')} — the oracle's setup applies sliders, and a slider poses the slots its animation keys at a time read off the bones, which are absent`;
}

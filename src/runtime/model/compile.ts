import type { CompiledDocument } from '../../core/index.ts';
import { constraintsAbsentWhy, pathAnimationsWhy } from '../../core/constraints.ts';
import { steppedPreviousPassWhy } from '../../core/constraints_physics.ts';
import { compileAnimation } from './animation.ts';
import { compileSlots } from './attachments.ts';
import { compileConstraints, resolvePathSetup } from './constraints.ts';
import { Refusals, RuntimeInputError, RuntimeRefusal, type RuntimeMissing } from './refusals.ts';
import { compileSkeleton } from './skeleton.ts';
import type { RuntimeAnimation, RuntimeModel, RuntimeOptions, RuntimePlant } from './types.ts';

/** The view compiled for the runtime poser, or every construct it misses refused by name — the header. */
export function compileRuntime(doc: CompiledDocument, options: RuntimeOptions = {}, plant: RuntimePlant = {}): RuntimeModel {
  const refusals = new Refusals(new Set(plant.admit ?? []));
  const ignoreEvents = (options.ignore ?? []).includes('events');

  const absentWhy = constraintsAbsentWhy(doc) ?? pathAnimationsWhy(doc) ?? steppedPreviousPassWhy(doc);
  if (absentWhy !== null) refusals.note('oracle-absent', `the oracle leaves the bones out: ${absentWhy}`);

  // --- bones ---
  const {
    nb, boneIndex, indexOf, slotIndex, slotIndexOf, active, parents, modes, activeFlags, lengths, setup, subtreeStart, flat,
  } = compileSkeleton(doc, plant);

  // --- constraints, in the document's order ---
  const constraints = compileConstraints(doc, active, indexOf, slotIndexOf, parents, modes, plant, refusals);

  // --- slots and the records they show ---
  const slotSetup = compileSlots(doc, active, indexOf, nb, plant, refusals);
  const { slots, attachments, resolve } = slotSetup;
  const { hasPath, maxPathSpaces, maxPathVertices } = resolvePathSetup(constraints, slots, attachments);

  // --- animations ---
  const animations = new Map<string, RuntimeAnimation>();
  const sliderAnimations = new Map<string, RuntimeAnimation>();
  const refused: Array<{ animation: string; missing: RuntimeMissing[] }> = [];
  let cursorMax = 0;
  for (const anim of doc.animations) {
    const { track, slider } = compileAnimation(anim, refusals, ignoreEvents, boneIndex, slotIndex, slots, constraints, doc, (si, ph) => resolve(si, ph, anim.name));
    const missing = refusals.byAnimation.get(anim.name);
    if (missing !== undefined && missing.length > 0) refused.push({ animation: anim.name, missing });
    else {
      animations.set(anim.name, track);
      if (slider !== null) sliderAnimations.set(anim.name, slider);
      cursorMax = Math.max(cursorMax, track.cursors);
    }
  }

  for (const c of constraints) if (c.kind === 'slider') {
    const a = sliderAnimations.get(c.setup.animation) ?? animations.get(c.setup.animation);
    if (a !== undefined) c.animation = a;
    else for (const m of refusals.byAnimation.get(c.setup.animation) ?? []) refusals.note(m.feature, `slider "${c.name}" applies refused animation "${c.setup.animation}": ${m.detail}`);
  }
  if (refusals.model.length > 0) throw new RuntimeRefusal(refusals.model);
  const names = doc.animations.map((a) => a.name);
  return {
    omitPhysics: plant.omitPhysics === true,
    sliderAsTrack: plant.sliderAsTrack === true,
    omitDeform: plant.omitDeform === true,
    deformAfterWeights: plant.deformAfterWeights === true,
    omitPath: plant.omitPath === true,
    ignorePhysicsScope: plant.ignorePhysicsScope === true,
    omitDrawOrder: plant.omitDrawOrder === true,
    omitDarkColour: plant.omitDarkColour === true,
    hasPath,
    maxPathSpaces,
    maxPathVertices,
    deformCount: slotSetup.deformCount,
    eventWrapOffByOne: plant.eventWrapOffByOne === true,
    restoreEventsFromStart: plant.restoreEventsFromStart === true,
    doc,
    boneNames: doc.bones.map((b) => b.name),
    parents,
    modes,
    active: activeFlags,
    lengths,
    setup,
    subtreeStart,
    subtrees: Int32Array.from(flat),
    slots,
    attachments,
    vertexCount: slotSetup.vertexCount,
    constraints,
    animations,
    refused,
    cursors: cursorMax,
    scratch: plant.scratchByBones === true ? Math.max(1, nb) : Math.max(1, nb, ...constraints.map((c) => c.bones.length)),
    animation(name: string): RuntimeAnimation {
      const found = animations.get(name);
      if (found !== undefined) return found;
      const no = refused.find((r) => r.animation === name);
      if (no !== undefined) throw new RuntimeRefusal(no.missing);
      throw new RuntimeInputError(`animation ${JSON.stringify(name)} is not one of this document's [${names.join(', ')}]`);
    },
  };
}

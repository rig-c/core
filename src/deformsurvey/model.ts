import { CoreInputError, underSkin, type CompiledDocument } from '../core/index.ts';
import {
  float32Rows,
  meshWorld,
  poseDial as corePoseDial,
  poseDialCombination,
  poseJump,
  recordIdentity,
  sliderRecordOf,
  slotDraw,
  type CoreSurveyPose,
} from '../core/hooks.ts';
import { modelStructure, type SurveyMesh, type SurveySkin, type SurveyStructure } from '../deformstructure.ts';
import type { DeformSliderCombination } from '../types.ts';
import type { DeformSurvey, SurveyPose, CombinedSurveyPoser } from './types.ts';
import { surveyWith } from './survey.ts';
import { type CombinedDeformSurvey, surveyCombinationsWith } from './combinations.ts';

/** A pose of the core's, read through the structure's slot names and each mesh's model record. */
function corePose(pose: CoreSurveyPose, structure: SurveyStructure): SurveyPose {
  const slotName = (slotIndex: number): string => {
    const name = structure.slotName(slotIndex);
    if (name === `#${slotIndex}`) throw new CoreInputError(`slot #${slotIndex} is not a slot of the skeleton`);
    return name;
  };
  const recordOf = (attachment: SurveyMesh): { skin: string; slot: string; placeholder: string } => {
    const r = attachment.record;
    if (r === null) throw new CoreInputError(`mesh "${attachment.name}" is in no skin of the skeleton, so it names no model record`);
    return r;
  };
  const world = (slotIndex: number, attachment: SurveyMesh, deform: 'posed' | 'cleared' | ArrayLike<number>): Float32Array =>
    float32Rows(meshWorld(pose, slotName(slotIndex), recordOf(attachment), deform));
  return {
    under: () => pose.doc.skin,
    shownAt: (slotIndex, attachment) => {
      const d = slotDraw(pose, slotName(slotIndex));
      const r = recordOf(attachment);
      const showsThisMesh = d.identity !== null && d.identity === recordIdentity(r.skin, r.slot, r.placeholder);
      return { shown: d.shown, showsThisMesh, slotAlpha: d.slotAlpha, attachmentAlpha: d.attachmentAlpha, alpha: showsThisMesh ? d.slotAlpha * d.attachmentAlpha : 0 };
    },
    deformed: (slotIndex, attachment) => world(slotIndex, attachment, 'posed'),
    plain: (slotIndex, attachment) => world(slotIndex, attachment, 'cleared'),
    withDeform: (slotIndex, attachment, deform) => world(slotIndex, attachment, deform),
    rows: (slotIndex, attachment, deform) => meshWorld(pose, slotName(slotIndex), recordOf(attachment), deform),
  };
}

/**
 * The survey's poses through rigc's own core over the model document
 * (`./core/hooks.ts`). A skin is worn by name — the core's view of one skin
 * (`underSkin`) — so a skeleton declaring two skins of one name, and a pose
 * wearing none, are refused by name: neither reaches the survey through
 * `SkeletonJson` (`placementOf`'s note), and neither has a view to pose.
 * `structure` is whichever reader's: the model document's on a build the core
 * poses, the runtime's where the hooks are held to spine-core's.
 */
export function corePoser(structure: SurveyStructure, doc: CompiledDocument): CombinedSurveyPoser {
  const views = new Map<string, CompiledDocument>();
  const viewOf = (skin: SurveySkin | null): CompiledDocument => {
    if (skin === null) throw new CoreInputError('the survey asked for a pose wearing no skin, and the core poses one skin\'s view');
    if (structure.skinsNamed(skin.name) > 1) throw new CoreInputError(`the skeleton declares two skins named "${skin.name}", and the model names a skin by its name`);
    const cached = views.get(skin.name);
    if (cached !== undefined) return cached;
    const view = underSkin(doc, skin.name);
    views.set(skin.name, view);
    return view;
  };
  return {
    track: (skin, animation, time) => corePose(poseJump(viewOf(skin), animation, time), structure),
    combination: (skin, inputs) => {
      const { pose, applied } = poseDialCombination(viewOf(skin), inputs.map(({ slider, field, value }) =>
        field === null || slider.bone === null ? { slider: slider.name, time: value } : { bone: slider.bone, field, value },
      ));
      return { pose: corePose(pose, structure), applied };
    },
    dial: (skin, slider) => {
      const view = viewOf(skin);
      const record = sliderRecordOf(view, slider.name);
      const boneName = record.bone;
      let last: CoreSurveyPose | null = null;
      return {
        hasBone: boneName !== null,
        base: (field) => {
          const bone = view.bones.find((b) => b.name === boneName);
          if (bone === undefined) throw new CoreInputError(`slider "${slider.name}"'s bone is not a bone of the model document`);
          const v = bone[field];
          return v ?? (field === 'scaleX' || field === 'scaleY' ? 1 : 0);
        },
        at: (field, candidate) => {
          const posed = corePoseDial(view, field === null || boneName === null ? { slider: slider.name, time: candidate } : { bone: boneName, field, value: candidate }, slider.name);
          last = posed;
          return { read: field === null || posed.read === null ? candidate : posed.read, applied: posed.applied };
        },
        pose: () => {
          if (last === null) throw new CoreInputError(`slider "${slider.name}"'s dial was asked for its pose before it was posed`);
          return corePose(last, structure);
        },
      };
    },
  };
}

/**
 * The survey off a model document alone: its structure read by `read` —
 * `modelStructure` unless a control plants a misreading (`DM13`) — and posed
 * through the core, as `surveyOfBuild`'s model path takes it.
 */
export function surveyOfModel(doc: CompiledDocument, exempt: ReadonlySet<string>, read: (doc: CompiledDocument) => SurveyStructure = modelStructure): DeformSurvey {
  const structure = read(doc);
  return { ...surveyWith(structure, exempt, corePoser(structure, doc)), source: { used: 'model', why: null } };
}

export function surveyModelDeformCombinations(doc: CompiledDocument, combinations: readonly DeformSliderCombination[], exempt: ReadonlySet<string>): CombinedDeformSurvey {
  const structure = modelStructure(doc);
  return surveyCombinationsWith(structure, corePoser(structure, doc), combinations, exempt);
}

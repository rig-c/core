import { CompileError } from '../errors.ts';
import type { RigSkeletonHeader } from './setup-types.ts';
import type { RigSpec } from './spec-types.ts';

/**
 * Does this header state that the skeleton has no stage?
 *
 * One reading of the spelling, exported so that the compiler, the emitter and
 * anything that grows a third opinion later read it the same way. `parseRigSpec`
 * has already refused the half-stated shapes by the time this is asked, so the
 * two `null`s travel together.
 */
export function declaresNoStage(header: RigSkeletonHeader | undefined): boolean {
  return header !== undefined && header.width === null && header.height === null;
}

export function checkStage(spec: RigSpec, where: string): void {
  // The stage, stated or stated absent. Half a statement is refused here rather
  // than resolved in `compile`, because which half was meant is not derivable
  // and a compiler that picks one is inventing a number (issue #578).
  const header = spec.skeleton;
  if (header !== undefined) {
    if (header.audio !== undefined && header.audio !== null && typeof header.audio !== 'string') {
      throw new CompileError(
        `${where}: "skeleton" states audio ${JSON.stringify(header.audio)}; it is a path from the skeleton file to ` +
          'its audio folder, or null for none — a string or null', 'CE_RIG_SKELETON_AUDIO_TYPE',
      );
    }
    const noWidth = header.width === null;
    const noHeight = header.height === null;
    if (noWidth !== noHeight) {
      const stated = noWidth ? 'height' : 'width';
      const absent = noWidth ? 'width' : 'height';
      throw new CompileError(
        `${where}: "skeleton" states ${absent}: null and a ${stated} of ` +
          `${JSON.stringify(noWidth ? header.height : header.width)}. A stage has both extents or neither: ` +
          'write both as null for "this skeleton declares no stage", or give both a number', 'CE_RIG_STAGE_EXTENTS_PAIR',
      );
    }
    if (noWidth && noHeight && (header.x !== undefined || header.y !== undefined)) {
      const origin = [header.x !== undefined ? 'x' : null, header.y !== undefined ? 'y' : null].filter((k) => k !== null);
      throw new CompileError(
        `${where}: "skeleton" declares no stage (width: null, height: null) and still states ${origin.join(' and ')}. ` +
          `${origin.length === 1 ? 'That is an origin' : 'Those are an origin'} for a box that is not there: ` +
          'drop them, or state a width and a height', 'CE_RIG_ABSENT_STAGE_ORIGIN',
      );
    }
    // The stage's box (issue #1168): both names stated, and a stage to draw it from.
    const box = header.stageBox;
    if (box !== undefined) {
      const missing = (['slot', 'attachment'] as const).filter((key) => typeof box[key] !== 'string' || box[key].length === 0);
      if (missing.length > 0) {
        throw new CompileError(
          `${where}: skeleton.stageBox states no ${missing.map((key) => `"${key}"`).join(' and ')}. It names the slot the ` +
            'stage box goes in and the attachment name it carries — `{ "slot": "stage", "attachment": "stage" }` — ' +
            'and both are required: rigc writes the box\'s numbers from the stage and names nothing on its own', 'CE_RIG_STAGE_BOX_NAMES_REQUIRED',
        );
      }
      if (noWidth && noHeight) {
        throw new CompileError(
          `${where}: skeleton.stageBox asks for the stage as a bounding box in slot "${box.slot}", and "skeleton" ` +
            'declares no stage (width: null, height: null) — a box around nothing. State a width and a height, or ' +
            'drop stageBox', 'CE_RIG_STAGE_BOX_WITHOUT_STAGE',
        );
      }
    }
  }
}

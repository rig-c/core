import { MODEL_DOCUMENT_SPEC } from '../model.ts';
import { isObj } from '../assertions/values.ts';
import type { StageFacts } from '../assertions/facts/stage.ts';
import { SKIP_NO_STAGE_BOX, type StageBoxFacts } from '../assertions/facts/stage_box.ts';

/** The stage a `rigc-compiled/3` document states, or `undefined` where there is no such document (`spineStage`). */
export function documentStage(modelText: string | undefined): StageFacts | undefined {
  if (modelText === undefined) return undefined;
  let doc: unknown;
  try {
    doc = JSON.parse(modelText);
  } catch {
    return undefined;
  }
  if (!isObj(doc) || doc.spec !== MODEL_DOCUMENT_SPEC || !('stage' in doc)) return undefined;
  const stage = doc.stage;
  if (stage === null) return { width: undefined, height: undefined };
  if (isObj(stage) && typeof stage.width === 'number' && typeof stage.height === 'number') return { width: stage.width, height: stage.height };
  return undefined;
}

/** The box a `rigc-compiled/3` document's stage asks for, with that stage — or the SKIP's reason where nothing asks (`spineStageBox`). */
export function documentStageBox(modelText: string | undefined): StageBoxFacts['asked'] & object | string {
  if (modelText === undefined) return SKIP_NO_STAGE_BOX;
  let doc: unknown;
  try {
    doc = JSON.parse(modelText);
  } catch {
    return SKIP_NO_STAGE_BOX;
  }
  if (!isObj(doc) || doc.spec !== MODEL_DOCUMENT_SPEC || !isObj(doc.stage)) return SKIP_NO_STAGE_BOX;
  const { x, y, width, height, box } = doc.stage;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number' || typeof height !== 'number') return SKIP_NO_STAGE_BOX;
  if (!isObj(box)) return SKIP_NO_STAGE_BOX;
  if (typeof box.slot !== 'string' || typeof box.attachment !== 'string') return SKIP_NO_STAGE_BOX;
  return { slot: box.slot, attachment: box.attachment, stage: { x, y, width, height } };
}

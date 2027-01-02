import { type CoreContext } from './context.ts';
import { runCoSetupBones, type CoSetupBonesExtras } from './co-setup/bones.ts';
import { ONE, UNTRIMMED4, atlasOf, modelOf, runCoSetupSlots } from './co-setup/slots.ts';
import { probeAtlas, probeModelText, probeSkeleton } from './co-setup/attachment-fixtures.ts';
import { runCoSetupAttachments } from './co-setup/attachments.ts';
import { runCoSetupWeightedIndices } from './co-setup/weighted-indices.ts';
import { runCoSetupWalkRows } from './co-setup/walk-rows.ts';

export function runCoSetup(ctx: CoreContext, extras: CoSetupBonesExtras) {
  runCoSetupBones(ctx, extras);
  runCoSetupSlots(ctx);
  runCoSetupAttachments(ctx);
  runCoSetupWeightedIndices(ctx);
  runCoSetupWalkRows(ctx);
  return { UNTRIMMED4, atlasOf, modelOf, probeSkeleton, probeAtlas, ONE, probeModelText };
}
